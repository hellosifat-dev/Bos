<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Ticket;
use App\Models\TicketCategory;
use App\Models\User;
use App\Services\AuditService;
use App\Services\SupportService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The support desk queue: customer tickets and staff requests. Everyone with
 * support.view sees the whole queue; replying and changing need support.edit.
 */
class TicketController extends CrudController
{
    protected string $model = Ticket::class;
    protected string $module = 'support';
    protected array $searchable = ['tickets.subject', 'tickets.number', 'tickets.contact_name', 'tickets.contact_phone', 'tickets.contact_email'];
    protected array $filters = ['status', 'priority', 'category_id', 'assignee_id', 'customer_id', 'order_id', 'kind', 'channel', 'branch_id'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private SupportService $support)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        $me = $request->user()->id;
        return parent::query($request)
            ->with(['category:id,name', 'assignee:id,first_name,last_name', 'customer:id,name,phone', 'requester:id,first_name,last_name', 'order:id,number'])
            ->withCount(['messages as replies_count' => fn ($q) => $q->where('kind', 'reply')])
            ->when($request->query('view'), fn ($q, $view) => match ($view) {
                'mine'       => $q->active()->where('assignee_id', $me),
                'unassigned' => $q->active()->whereNull('assignee_id'),
                'open'       => $q->active(),
                'overdue'    => $q->overdue(),
                'done'       => $q->whereIn('status', ['resolved', 'closed']),
                default      => $q,
            });
    }

    public function index(Request $request): JsonResponse
    {
        // Work views put what is due soonest first; history views the newest.
        if (in_array($request->query('view'), ['mine', 'unassigned', 'open', 'overdue'], true) || $request->query('sort') === 'due') {
            $this->orderBy = 'due_at';
            $this->orderDir = 'asc';
        } elseif ($request->query('view') === 'done') {
            $this->orderBy = 'resolved_at';
        }
        return parent::index($request);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $business = app('current_business')->id;
        return [
            'subject'       => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'description'   => 'nullable|string|max:10000',
            'kind'          => $record ? 'prohibited' : 'in:customer,internal',
            'status'        => $record ? 'in:' . implode(',', Ticket::STATUSES) : 'prohibited',
            'priority'      => 'in:' . implode(',', Ticket::PRIORITIES),
            'channel'       => 'in:' . implode(',', Ticket::CHANNELS),
            'category_id'   => ['nullable', $this->inBusiness('ticket_categories')],
            'customer_id'   => ['nullable', Rule::exists('customers', 'id')->where('business_id', $business)->whereNull('deleted_at')],
            'order_id'      => ['nullable', $this->inBusiness('orders')],
            'branch_id'     => ['nullable', BusinessScope::branch()],
            'contact_name'  => 'nullable|string|max:255',
            'contact_phone' => 'nullable|string|max:40',
            'contact_email' => 'nullable|email|max:255',
            'requester_id'  => ['nullable', BusinessScope::member()],
            'assignee_id'   => ['nullable', BusinessScope::member()],
        ];
    }

    protected function present(Model $record): array
    {
        return $record->toArray() + ['is_overdue' => $record->isOverdue()];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules($request));
        $data['kind'] ??= 'customer';
        if ($data['kind'] === 'internal') {
            $data['channel'] = 'internal';
            $data['requester_id'] ??= $request->user()->id;
        }
        $ticket = $this->support->open(app('current_business'), $data, $request->user());
        $this->audit->record('create', $this->module, $ticket->id, null, $data);

        return response()->json(['success' => true, 'message' => "Ticket {$ticket->number} opened.",
            'data' => $this->present($this->query($request)->findOrFail($ticket->id))], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $ticket = $this->find($request, $id);
        $old = $ticket->toArray();
        $data = $request->validate($this->rules($request, $ticket));
        $this->support->change($ticket, $data, $request->user());
        $this->audit->record('update', $this->module, $ticket->id, $old, $data);

        return response()->json(['success' => true, 'message' => 'Ticket updated.', 'data' => $this->present($this->query($request)->findOrFail($ticket->id))]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $ticket = $this->find($request, $id)->load(['messages.user:id,first_name,last_name', 'creator:id,first_name,last_name', 'branch:id,name']);

        $history = $ticket->customer_id
            ? Ticket::where('customer_id', $ticket->customer_id)->whereKeyNot($ticket->id)->latest('id')->limit(5)
                ->get(['id', 'number', 'subject', 'status', 'created_at'])
            : collect();

        return response()->json(['success' => true, 'data' => $this->present($ticket) + [
            'messages'         => $ticket->messages,
            'creator'          => $ticket->creator?->only(['id', 'first_name', 'last_name']),
            'branch'           => $ticket->branch?->only(['id', 'name']),
            'customer_tickets' => $history,
        ]]);
    }

    /** Reply to the customer or requester, or leave an internal note (note=true). */
    public function message(Request $request, string $id): JsonResponse
    {
        $ticket = $this->find($request, $id);
        $data = $request->validate(['body' => 'required|string|max:10000', 'note' => 'sometimes|boolean']);
        $message = $this->support->message($ticket, $request->user(), $data['body'], (bool) ($data['note'] ?? false));

        return response()->json(['success' => true, 'data' => $message->load('user:id,first_name,last_name')], 201);
    }

    /** The desk at a glance: what is open, late and due, and how the team is doing. */
    public function summary(Request $request): JsonResponse
    {
        $business = app('current_business');
        $tz = $business->timezone ?: config('app.timezone');
        $endOfToday = now($tz)->endOfDay()->utc();

        $active = Ticket::active()->get(['id', 'status', 'priority', 'category_id', 'assignee_id', 'due_at']);
        $recent = Ticket::where('created_at', '>=', now()->subDays(30))->get(['id', 'created_at', 'first_response_at', 'resolved_at', 'due_at', 'assignee_id']);
        $resolved30 = Ticket::whereNotNull('resolved_at')->where('resolved_at', '>=', now()->subDays(30))->get(['id', 'created_at', 'resolved_at', 'due_at', 'assignee_id']);

        // Average minutes from opening to $end, over the tickets that reached it.
        $minutes = function ($rows, string $end): ?int {
            $done = $rows->filter(fn ($t) => $t->{$end});
            return $done->isEmpty() ? null : (int) round($done->avg(fn ($t) => $t->created_at->diffInMinutes($t->{$end})));
        };
        $withDue = $resolved30->filter(fn ($t) => $t->due_at);

        $users = User::whereIn('id', $active->pluck('assignee_id')->merge($resolved30->pluck('assignee_id'))->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])->keyBy('id');
        $byAgent = $active->groupBy(fn ($t) => $t->assignee_id ?? 0)->map(fn ($rows, $uid) => [
            'user'     => $uid ? $users->get($uid) : null,
            'open'     => $rows->count(),
            'overdue'  => $rows->filter(fn ($t) => $t->isOverdue())->count(),
            'resolved' => $resolved30->where('assignee_id', $uid ?: null)->count(),
        ])->sortByDesc('open')->values();

        $categories = TicketCategory::pluck('name', 'id');

        return response()->json(['success' => true, 'data' => [
            'open'                => $active->count(),
            'pending'             => $active->where('status', 'pending')->count(),
            'unassigned'          => $active->whereNull('assignee_id')->count(),
            'overdue'             => $active->filter(fn ($t) => $t->isOverdue())->count(),
            'due_today'           => $active->filter(fn ($t) => $t->due_at && !$t->due_at->isPast() && $t->due_at->lte($endOfToday))->count(),
            'mine'                => $active->where('assignee_id', $request->user()->id)->count(),
            'created_7d'          => $recent->filter(fn ($t) => $t->created_at->gte(now()->subDays(7)))->count(),
            'resolved_7d'         => $resolved30->filter(fn ($t) => $t->resolved_at->gte(now()->subDays(7)))->count(),
            'first_response_mins' => $minutes($recent, 'first_response_at'),
            'resolution_mins'     => $minutes($resolved30, 'resolved_at'),
            'on_time_rate'        => $withDue->count() ? (int) round(100 * $withDue->filter(fn ($t) => $t->resolved_at->lte($t->due_at))->count() / $withDue->count()) : null,
            'by_agent'            => $byAgent,
            'by_category'         => $active->groupBy(fn ($t) => $t->category_id ?? 0)
                ->map(fn ($rows, $cid) => ['name' => $cid ? ($categories[$cid] ?? 'Other') : 'No category', 'open' => $rows->count()])
                ->sortByDesc('open')->values(),
            'by_priority'         => collect(Ticket::PRIORITIES)->mapWithKeys(fn ($p) => [$p => $active->where('priority', $p)->count()]),
        ]]);
    }

    public function settings(): JsonResponse
    {
        $business = app('current_business');
        return response()->json(['success' => true, 'data' => [
            'sla_hours'  => $this->support->slaHours($business),
            'categories' => TicketCategory::with('defaultAssignee:id,first_name,last_name')->orderBy('position')->orderBy('name')->get(),
        ]]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $rules = [];
        foreach (Ticket::PRIORITIES as $p) {
            $rules["sla_hours.{$p}"] = 'required|integer|min:1|max:2160';
        }
        $data = $request->validate($rules);
        $hours = $this->support->saveSlaHours(app('current_business'), $data['sla_hours']);
        $this->audit->record('update', 'support', app('current_business')->id, null, $data);

        return response()->json(['success' => true, 'message' => 'Answer-by times saved.', 'data' => ['sla_hours' => $hours]]);
    }
}
