<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Asset;
use App\Models\Employee;
use App\Models\Event;
use App\Models\LeaveRequest;
use App\Models\Notice;
use App\Models\Payslip;
use App\Models\ShiftAssignment;
use App\Models\Task;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * "My work": what the signed-in person needs for themselves, whatever their
 * role: their tasks, shifts, leave, payslips, assets, meetings and notices.
 */
class SelfServiceController extends Controller
{
    private function employee(Request $request): ?Employee
    {
        return Employee::with(['department:id,name', 'designation:id,name', 'branch:id,name'])
            ->where('user_id', $request->user()->id)->first();
    }

    public function overview(Request $request): JsonResponse
    {
        $user = $request->user();
        $employee = $this->employee($request);
        $today = now()->toDateString();

        $tasks = Task::with('project:id,name,color')->where('assignee_id', $user->id)->where('status', '!=', 'done')
            ->orderByRaw('due_date IS NULL')->orderBy('due_date')->limit(8)->get();

        $meetings = Event::where('ends_at', '>=', now())->where('starts_at', '<=', now()->addDays(7))
            ->where(fn ($w) => $w->where('created_by', $user->id)->orWhereHas('attendees', fn ($a) => $a->where('users.id', $user->id)))
            ->orderBy('starts_at')->limit(5)->get(['id', 'title', 'kind', 'starts_at', 'ends_at', 'all_day', 'location']);

        $notices = Notice::for($employee)->where(fn ($w) => $w->whereNull('expires_at')->orWhereDate('expires_at', '>=', $today))
            ->whereDoesntHave('reads', fn ($r) => $r->where('user_id', $user->id))
            ->orderByDesc('pinned')->latest('id')->limit(5)->get(['id', 'title', 'pinned', 'created_at']);

        return response()->json(['success' => true, 'data' => [
            'employee'   => $employee,
            'tasks'      => $tasks,
            'task_counts'=> [
                'open'    => Task::where('assignee_id', $user->id)->where('status', '!=', 'done')->count(),
                'late'    => Task::where('assignee_id', $user->id)->where('status', '!=', 'done')->whereDate('due_date', '<', $today)->count(),
                'due_today' => Task::where('assignee_id', $user->id)->where('status', '!=', 'done')->whereDate('due_date', $today)->count(),
            ],
            'shifts'     => $employee ? ShiftAssignment::with('shift')->where('employee_id', $employee->id)
                ->whereBetween('date', [$today, now()->addDays(6)->toDateString()])->orderBy('date')->get() : [],
            'meetings'   => $meetings,
            'notices'    => $notices,
            'leave'      => $employee ? LeaveRequest::where('employee_id', $employee->id)->latest('start_date')->limit(5)->get() : [],
            'leave_taken'=> $employee ? (float) LeaveRequest::where('employee_id', $employee->id)->where('status', 'approved')
                ->whereYear('start_date', now()->year)->sum('days') : 0,
            'assets'     => $employee ? Asset::where('employee_id', $employee->id)->get(['id', 'tag', 'name', 'category', 'serial_number']) : [],
        ]]);
    }

    public function payslips(Request $request): JsonResponse
    {
        $employee = $this->employee($request);
        if (!$employee) {
            return response()->json(['success' => true, 'data' => []]);
        }
        // Only approved or paid runs: drafts can still change.
        $slips = Payslip::with('run:id,period,status,paid_at')->where('employee_id', $employee->id)
            ->whereHas('run', fn ($q) => $q->whereIn('status', ['approved', 'paid'])->where('business_id', app('current_business')->id))
            ->get()->sortByDesc(fn ($s) => $s->run->period)->values();
        return response()->json(['success' => true, 'data' => $slips]);
    }

    /** People in this business, for picking an assignee or attendee. Names only. */
    public function team(Request $request): JsonResponse
    {
        $business = app('current_business');
        $ids = \App\Models\UserRole::where('business_id', $business->id)->pluck('user_id')->push($business->owner_id)->filter()->unique();
        $term = mb_strtolower(trim((string) $request->query('search', '')));
        $people = \App\Models\User::whereIn('id', $ids)->where('status', 'active')
            ->when($term !== '', fn ($q) => $q->whereRaw("LOWER(first_name || ' ' || last_name) LIKE ?", ['%' . $term . '%']))
            ->orderBy('first_name')->limit(200)->get(['id', 'first_name', 'last_name']);
        return response()->json(['success' => true, 'data' => $people]);
    }
}
