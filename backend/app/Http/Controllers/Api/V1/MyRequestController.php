<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Ticket;
use App\Models\TicketCategory;
use App\Services\AppRegistry;
use App\Services\SupportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * "My requests": anyone in the business can ask the support team for help
 * (a broken laptop, a payslip question) and follow the answers. They see
 * replies and changes, never the team's internal notes.
 */
class MyRequestController extends Controller
{
    public function __construct(private SupportService $support) {}

    private function guard(): void
    {
        abort_unless(app(AppRegistry::class)->moduleEnabled(app('current_business'), 'support'), 403, 'The support desk is switched off for this business.');
    }

    private function mine(Request $request, string $id): Ticket
    {
        return Ticket::where('requester_id', $request->user()->id)->findOrFail($id);
    }

    public function index(Request $request): JsonResponse
    {
        $this->guard();
        $tickets = Ticket::with(['category:id,name', 'assignee:id,first_name,last_name'])
            ->where('requester_id', $request->user()->id)
            ->orderByRaw("CASE WHEN status IN ('open', 'pending') THEN 0 ELSE 1 END")->latest('id')->limit(100)->get();
        return response()->json(['success' => true, 'data' => $tickets]);
    }

    public function categories(): JsonResponse
    {
        $this->guard();
        return response()->json(['success' => true, 'data' => TicketCategory::where('internal', true)->orderBy('position')->orderBy('name')->get(['id', 'name'])]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->guard();
        $user = $request->user();
        $data = $request->validate([
            'subject'     => 'required|string|max:255',
            'description' => 'nullable|string|max:10000',
            'priority'    => 'in:low,normal,high,urgent',
            'category_id' => ['nullable', Rule::exists('ticket_categories', 'id')->where('business_id', app('current_business')->id)->where('internal', true)],
        ]);

        $ticket = $this->support->open(app('current_business'), $data + [
            'kind'          => 'internal',
            'channel'       => 'internal',
            'requester_id'  => $user->id,
            'contact_name'  => $user->name,
            'contact_email' => $user->email,
            'branch_id'     => Employee::where('user_id', $user->id)->value('branch_id'),
        ], $user);

        return response()->json(['success' => true, 'message' => "Request {$ticket->number} sent to the support team.", 'data' => $ticket], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $this->guard();
        $ticket = $this->mine($request, $id)->load(['category:id,name', 'assignee:id,first_name,last_name',
            'messages' => fn ($q) => $q->where('kind', '!=', 'note')->with('user:id,first_name,last_name')]);
        return response()->json(['success' => true, 'data' => $ticket]);
    }

    public function reply(Request $request, string $id): JsonResponse
    {
        $this->guard();
        $ticket = $this->mine($request, $id);
        abort_if($ticket->status === 'closed', 422, 'This request is closed. Raise a new one if you still need help.');
        $data = $request->validate(['body' => 'required|string|max:10000']);
        $message = $this->support->message($ticket, $request->user(), $data['body'], false, true);

        return response()->json(['success' => true, 'data' => $message->load('user:id,first_name,last_name')], 201);
    }
}
