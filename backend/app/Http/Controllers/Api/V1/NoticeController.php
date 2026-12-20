<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Employee;
use App\Models\Notice;
use App\Models\NoticeRead;
use App\Models\User;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Notice board. Everyone sees the notices meant for them (all staff, their
 * department or their branch); people who post notices see every one and who
 * has read it.
 */
class NoticeController extends CrudController
{
    protected string $model = Notice::class;
    protected string $module = 'notices';
    protected array $searchable = ['title', 'body'];
    protected array $filters = ['audience'];

    public function __construct(AuditService $audit, private NotifyService $notify)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        $user = $request->user();
        $poster = BusinessScope::can($user, 'notices.create');
        return parent::query($request)
            ->with(['author:id,first_name,last_name', 'department:id,name', 'branch:id,name'])
            ->withCount('reads')
            ->withExists(['reads as read_by_me' => fn ($q) => $q->where('user_id', $user->id)])
            ->when(!$poster, fn ($q) => $q->for(Employee::where('user_id', $user->id)->first())
                ->where(fn ($w) => $w->whereNull('expires_at')->orWhereDate('expires_at', '>=', now()->toDateString())))
            ->when($request->boolean('unread'), fn ($q) => $q->whereDoesntHave('reads', fn ($r) => $r->where('user_id', $user->id)))
            ->orderByDesc('pinned');
    }

    public function index(Request $request): JsonResponse
    {
        $this->orderBy = 'id';
        $this->orderDir = 'desc';
        return parent::index($request);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'title'         => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'body'          => [$record ? 'sometimes' : 'required', 'string', 'max:20000'],
            'audience'      => 'in:all,department,branch',
            'department_id' => ['nullable', 'required_if:audience,department', BusinessScope::department()],
            'branch_id'     => ['nullable', 'required_if:audience,branch', BusinessScope::branch()],
            'pinned'        => 'boolean',
            'expires_at'    => 'nullable|date',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        $audience = $data['audience'] ?? $record?->audience ?? 'all';
        if ($audience !== 'department') {
            $data['department_id'] = null;
        }
        if ($audience !== 'branch') {
            $data['branch_id'] = null;
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
        }
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        if (!$record->wasRecentlyCreated) {
            return;
        }
        $business = app('current_business');
        $title = 'Notice: ' . $record->title;
        $body = mb_strimwidth(strip_tags($record->body), 0, 140, '…');

        if ($record->audience === 'all') {
            $this->notify->permission($business, 'notices.view', $title, $body, "/app/notices/{$record->id}", $request->user()->id);
            return;
        }
        $userIds = Employee::whereNotNull('user_id')
            ->when($record->audience === 'department', fn ($q) => $q->where('department_id', $record->department_id))
            ->when($record->audience === 'branch', fn ($q) => $q->where('branch_id', $record->branch_id))
            ->pluck('user_id')->unique()->reject(fn ($id) => $id === $request->user()->id);
        foreach (User::whereIn('id', $userIds)->get() as $user) {
            $this->notify->user($user, $business, $title, $body, "/app/notices/{$record->id}");
        }
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $notice = $this->find($request, $id);
        // Opening a notice marks it read.
        NoticeRead::firstOrCreate(['notice_id' => $notice->id, 'user_id' => $request->user()->id], ['read_at' => now()]);
        return response()->json(['success' => true, 'data' => $this->present($this->find($request, $id))]);
    }

    public function markRead(Request $request, string $id): JsonResponse
    {
        $notice = $this->find($request, $id);
        NoticeRead::firstOrCreate(['notice_id' => $notice->id, 'user_id' => $request->user()->id], ['read_at' => now()]);
        return response()->json(['success' => true]);
    }

    /** Who has read a notice, and who in its audience has not yet. */
    public function reads(Request $request, string $id): JsonResponse
    {
        $notice = $this->find($request, $id);
        $reads = NoticeRead::where('notice_id', $notice->id)->with('user:id,first_name,last_name')->orderBy('read_at')->get();
        $readIds = $reads->pluck('user_id')->all();

        $audience = Employee::where('status', 'active')->whereNotNull('user_id')
            ->when($notice->audience === 'department', fn ($q) => $q->where('department_id', $notice->department_id))
            ->when($notice->audience === 'branch', fn ($q) => $q->where('branch_id', $notice->branch_id))
            ->whereNotIn('user_id', $readIds)->orderBy('name')->get(['id', 'name', 'user_id']);

        return response()->json(['success' => true, 'data' => ['read' => $reads, 'not_read' => $audience]]);
    }

    public function unreadCount(Request $request): JsonResponse
    {
        $request->merge(['unread' => 1]);
        return response()->json(['success' => true, 'data' => ['count' => $this->query($request)->count()]]);
    }
}
