<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\LeaveRequest;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Support\BusinessScope;
use App\Services\HrService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class LeaveController extends Controller
{
    public function __construct(private HrService $hr, private AuditService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $page = LeaveRequest::with(['employee:id,name,employee_code', 'reviewer:id,first_name,last_name'])
            ->when(!$this->isApprover($request), fn ($q) => $q->whereIn('employee_id', $this->ownEmployeeIds($request)))
            ->when($request->query('status'), fn ($q, $v) => $q->where('status', $v))
            ->when($request->query('employee_id'), fn ($q, $v) => $q->where('employee_id', $v))
            ->when($request->query('type'), fn ($q, $v) => $q->where('type', $v))
            ->orderByDesc('start_date')
            ->paginate(min((int) $request->query('per_page', 15), 100));

        return response()->json([
            'success' => true,
            'data'    => $page->items(),
            'meta'    => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'employee_id' => ['required', Rule::exists('employees', 'id')->where('business_id', app('current_business')->id)],
            'type'        => 'required|in:annual,sick,casual,unpaid,other',
            'start_date'  => 'required|date',
            'end_date'    => 'required|date|after_or_equal:start_date',
            'reason'      => 'nullable|string',
        ]);

        // Staff without approval rights can only ask for leave for themselves.
        if (!$this->isApprover($request) && !in_array((int) $data['employee_id'], $this->ownEmployeeIds($request), true)) {
            throw ValidationException::withMessages(['employee_id' => ['You can only request leave for yourself.']]);
        }

        $leave = $this->hr->requestLeave(app('current_business'), $data);
        $this->audit->record('create', 'leave', $leave->id, null, $data);
        app(NotifyService::class)->permission(
            app('current_business'), 'leave.approve',
            'Leave request: ' . ($leave->employee?->name ?? 'employee'),
            ucfirst($leave->type) . " leave, {$leave->start_date->format('j M')} to {$leave->end_date->format('j M')}.",
            '/app/approvals', $request->user()->id, 'approval',
        );

        return response()->json(['success' => true, 'message' => 'Leave requested.', 'data' => $leave->load('employee:id,name')], 201);
    }

    public function approve(Request $request, string $id): JsonResponse
    {
        return $this->review($request, $id, true);
    }

    public function reject(Request $request, string $id): JsonResponse
    {
        return $this->review($request, $id, false);
    }

    private function review(Request $request, string $id, bool $approve): JsonResponse
    {
        $note  = $request->validate(['note' => 'nullable|string|max:255'])['note'] ?? null;
        $leave = LeaveRequest::findOrFail($id);

        if (in_array((int) $leave->employee_id, $this->ownEmployeeIds($request), true) && !BusinessScope::isOwner($request->user())) {
            throw ValidationException::withMessages(['status' => ['You cannot review your own leave request.']]);
        }

        $leave = $this->hr->review($leave, $approve, $note);
        $this->audit->record($approve ? 'approve' : 'reject', 'leave', $leave->id);
        $employeeUser = $leave->employee?->user_id ? \App\Models\User::find($leave->employee->user_id) : null;
        if ($employeeUser && $employeeUser->id !== $request->user()->id) {
            app(NotifyService::class)->user(
                $employeeUser, app('current_business'),
                $approve ? 'Your leave was approved' : 'Your leave was not approved',
                $note, '/app/leave', $approve ? 'success' : 'warning',
            );
        }

        return response()->json(['success' => true, 'message' => $approve ? 'Leave approved.' : 'Leave rejected.', 'data' => $leave]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $leave = LeaveRequest::findOrFail($id);
        if (!$this->isApprover($request) && !in_array((int) $leave->employee_id, $this->ownEmployeeIds($request), true)) {
            abort(403, 'You can only withdraw your own leave requests.');
        }
        if ($leave->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ['Only pending requests can be withdrawn.']]);
        }
        $leave->delete();
        $this->audit->record('delete', 'leave', $leave->id);

        return response()->json(['success' => true, 'message' => 'Leave request withdrawn.']);
    }

    private function isApprover(Request $request): bool
    {
        return BusinessScope::can($request->user(), 'leave.approve');
    }

    /** Employee records linked to the signed-in user in this business. */
    private function ownEmployeeIds(Request $request): array
    {
        return \App\Models\Employee::where('user_id', $request->user()->id)->pluck('id')->map(fn ($id) => (int) $id)->all();
    }
}
