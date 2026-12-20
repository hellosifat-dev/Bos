<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Document;
use App\Models\Project;
use App\Models\Task;
use App\Models\TaskChecklistItem;
use App\Models\TaskComment;
use App\Models\TimeLog;
use App\Models\User;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

/**
 * Tasks: on a project board or on their own. Without tasks.manage a person
 * sees and changes the tasks given to them, made by them, or in projects they
 * belong to.
 */
class TaskController extends CrudController
{
    protected string $model = Task::class;
    protected string $module = 'tasks';
    protected array $searchable = ['title'];
    protected array $filters = ['project_id', 'status', 'priority', 'assignee_id'];
    protected string $orderBy = 'position';

    public function __construct(AuditService $audit, private NotifyService $notify)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        $user = $request->user();
        return parent::query($request)
            ->with(['project:id,name,color', 'assignee:id,first_name,last_name'])
            ->withCount(['checklist', 'checklist as checklist_done_count' => fn ($q) => $q->where('done', true), 'comments', 'attachments'])
            ->withSum('timeLogs as minutes_logged', 'minutes')
            ->when($request->boolean('mine'), fn ($q) => $q->where('assignee_id', $user->id))
            ->when($request->boolean('made'), fn ($q) => $q->where('created_by', $user->id))
            ->when($request->boolean('open'), fn ($q) => $q->where('status', '!=', 'done'))
            ->when($request->boolean('overdue'), fn ($q) => $q->where('status', '!=', 'done')->whereDate('due_date', '<', now()->toDateString()))
            ->when($request->query('due_before'), fn ($q, $d) => $q->whereDate('due_date', '<=', $d))
            ->when(!BusinessScope::can($user, 'tasks.manage'), fn ($q) => $q->where(function ($w) use ($user) {
                $w->where('assignee_id', $user->id)->orWhere('created_by', $user->id)
                    ->orWhereHas('project', fn ($p) => $p->where('manager_id', $user->id)
                        ->orWhereHas('members', fn ($m) => $m->where('users.id', $user->id)));
            }));
    }

    public function index(Request $request): JsonResponse
    {
        // Boards ask for every task of a project at once, ordered by column then position.
        if ($request->boolean('board')) {
            $tasks = $this->query($request)->when($request->query('project_id'), fn ($q, $p) => $q->where('project_id', $p))
                ->when($request->query('assignee_id'), fn ($q, $a) => $q->where('assignee_id', $a))
                ->orderBy('position')->orderBy('id')->limit(1000)->get();
            return response()->json(['success' => true, 'data' => $tasks->map(fn ($t) => $this->present($t))->values()]);
        }
        $this->orderBy = $request->query('sort') === 'due' ? 'due_date' : 'id';
        $this->orderDir = $request->query('sort') === 'due' ? 'asc' : 'desc';
        return parent::index($request);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'project_id'     => ['nullable', $this->inBusiness('projects')],
            'title'          => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'description'    => 'nullable|string',
            'status'         => 'in:' . implode(',', Task::STATUSES),
            'priority'       => 'in:' . implode(',', Task::PRIORITIES),
            'assignee_id'    => ['nullable', BusinessScope::member()],
            'due_date'       => 'nullable|date',
            'estimate_hours' => 'nullable|numeric|min:0|max:9999',
            'checklist'      => 'sometimes|array|max:50',
            'checklist.*'    => 'string|max:255',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (!empty($data['project_id'])) {
            $this->assertProjectAccess($request, (int) $data['project_id']);
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
            $data['position'] = (int) Task::where('project_id', $data['project_id'] ?? null)->where('status', $data['status'] ?? 'todo')->max('position') + 1;
        }
        if (array_key_exists('status', $data)) {
            $data['completed_at'] = $data['status'] === 'done' ? ($record?->completed_at ?? now()) : null;
        }
        unset($data['checklist']);
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        foreach (array_values((array) $request->input('checklist', [])) as $i => $text) {
            if (trim($text) !== '') {
                TaskChecklistItem::create(['task_id' => $record->id, 'text' => trim($text), 'position' => $i]);
            }
        }
        if ($record->wasChanged('assignee_id') || $record->wasRecentlyCreated) {
            $this->tellAssignee($record, $request->user());
        }
    }

    protected function present(Model $record): array
    {
        $row = $record->toArray();
        $row['minutes_logged'] = (int) ($record->minutes_logged ?? 0);
        $row['is_late'] = $record->status !== 'done' && $record->due_date && $record->due_date->lt(today());
        return $row;
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id)->load(['checklist', 'comments.user:id,first_name,last_name', 'timeLogs.user:id,first_name,last_name',
            'attachments.uploader:id,first_name,last_name', 'creator:id,first_name,last_name']);
        return response()->json(['success' => true, 'data' => $this->present($task) + [
            'checklist'   => $task->checklist,
            'comments'    => $task->comments,
            'time_logs'   => $task->timeLogs,
            'attachments' => $task->attachments,
            'creator'     => $task->creator?->only(['id', 'first_name', 'last_name']),
        ]]);
    }

    /** Drag on the board: new column and place in it. */
    public function move(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id);
        $data = $request->validate(['status' => 'required|in:' . implode(',', Task::STATUSES), 'position' => 'nullable|integer|min:0']);

        $siblings = Task::where('project_id', $task->project_id)->where('status', $data['status'])->where('id', '!=', $task->id)
            ->orderBy('position')->orderBy('id')->pluck('id')->all();
        $at = min($data['position'] ?? count($siblings), count($siblings));
        array_splice($siblings, $at, 0, [$task->id]);
        foreach ($siblings as $i => $tid) {
            Task::whereKey($tid)->update(['position' => $i]);
        }

        $old = $task->status;
        $task->update(['status' => $data['status'], 'position' => $at,
            'completed_at' => $data['status'] === 'done' ? ($task->completed_at ?? now()) : null]);

        if ($old !== $data['status'] && $data['status'] === 'done' && $task->created_by && $task->created_by !== $request->user()->id) {
            $this->notify->user(User::find($task->created_by), app('current_business'), "Task done: {$task->title}",
                $request->user()->name . ' finished it.', "/app/tasks/{$task->id}", 'success');
        }

        return response()->json(['success' => true, 'data' => $this->present($this->find($request, $id))]);
    }

    public function addChecklist(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id);
        $data = $request->validate(['text' => 'required|string|max:255']);
        $item = TaskChecklistItem::create(['task_id' => $task->id, 'text' => $data['text'], 'position' => (int) $task->checklist()->max('position') + 1]);
        return response()->json(['success' => true, 'data' => $item], 201);
    }

    public function updateChecklist(Request $request, string $id, string $itemId): JsonResponse
    {
        $task = $this->find($request, $id);
        $item = TaskChecklistItem::where('task_id', $task->id)->findOrFail($itemId);
        $item->update($request->validate(['text' => 'sometimes|string|max:255', 'done' => 'sometimes|boolean']));
        return response()->json(['success' => true, 'data' => $item]);
    }

    public function deleteChecklist(Request $request, string $id, string $itemId): JsonResponse
    {
        $task = $this->find($request, $id);
        TaskChecklistItem::where('task_id', $task->id)->findOrFail($itemId)->delete();
        return response()->json(['success' => true]);
    }

    public function comment(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id);
        $data = $request->validate(['body' => 'required|string|max:5000']);
        $comment = TaskComment::create(['task_id' => $task->id, 'user_id' => $request->user()->id, 'body' => $data['body']]);

        // Tell the other people on the task.
        $me = $request->user();
        foreach (array_unique(array_filter([$task->assignee_id, $task->created_by])) as $uid) {
            if ((int) $uid !== $me->id) {
                $this->notify->user(User::find($uid), app('current_business'), "{$me->name} commented on {$task->title}",
                    mb_strimwidth($data['body'], 0, 140, '…'), "/app/tasks/{$task->id}");
            }
        }
        return response()->json(['success' => true, 'data' => $comment->load('user:id,first_name,last_name')], 201);
    }

    public function deleteComment(Request $request, string $id, string $commentId): JsonResponse
    {
        $task = $this->find($request, $id);
        $comment = TaskComment::where('task_id', $task->id)->findOrFail($commentId);
        if ($comment->user_id !== $request->user()->id && !BusinessScope::can($request->user(), 'tasks.manage')) {
            abort(403, 'You can only delete your own comments.');
        }
        $comment->delete();
        return response()->json(['success' => true]);
    }

    public function logTime(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id);
        $data = $request->validate([
            'date'    => 'required|date|before_or_equal:today',
            'minutes' => 'required|integer|min:1|max:1440',
            'note'    => 'nullable|string|max:255',
        ]);
        $log = TimeLog::create($data + ['task_id' => $task->id, 'project_id' => $task->project_id, 'user_id' => $request->user()->id]);
        return response()->json(['success' => true, 'data' => $log->load('user:id,first_name,last_name')], 201);
    }

    public function deleteTime(Request $request, string $id, string $logId): JsonResponse
    {
        $task = $this->find($request, $id);
        $log = TimeLog::where('task_id', $task->id)->findOrFail($logId);
        if ($log->user_id !== $request->user()->id && !BusinessScope::can($request->user(), 'tasks.manage')) {
            abort(403, 'You can only remove your own time.');
        }
        $log->delete();
        return response()->json(['success' => true]);
    }

    public function attach(Request $request, string $id): JsonResponse
    {
        $task = $this->find($request, $id);
        $request->validate(['file' => DocumentController::FILE_RULE]);
        $doc = DocumentController::store_file($request->file('file'), $request->user()->id, null, $task);
        return response()->json(['success' => true, 'data' => $doc->load('uploader:id,first_name,last_name')], 201);
    }

    /** Timesheet: minutes per person per day for a date range. */
    public function timesheet(Request $request): JsonResponse
    {
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from', 'project_id' => 'nullable|integer']);
        $mine = !BusinessScope::can($request->user(), 'tasks.manage');

        $logs = TimeLog::with(['task:id,title,project_id', 'task.project:id,name,color', 'user:id,first_name,last_name'])
            ->whereBetween('date', [$data['from'], $data['to']])
            ->when($mine, fn ($q) => $q->where('user_id', $request->user()->id))
            ->when($data['project_id'] ?? null, fn ($q, $p) => $q->where('project_id', $p))
            ->orderBy('date')->limit(2000)->get();

        return response()->json(['success' => true, 'data' => [
            'logs'  => $logs,
            'total' => (int) $logs->sum('minutes'),
        ]]);
    }

    protected function beforeDelete(Model $record): ?string
    {
        foreach ($record->attachments as $doc) {
            Storage::disk('local')->delete($doc->path);
            $doc->delete();
        }
        return null;
    }

    /** Can this person see the task? (Used for task attachments.) */
    public function visible(Request $request, int $taskId): bool
    {
        return $this->query($request)->whereKey($taskId)->exists();
    }

    /** Tasks this person may see. */
    public function visibleQuery(Request $request): Builder
    {
        return $this->query($request);
    }

    private function assertProjectAccess(Request $request, int $projectId): void
    {
        $user = $request->user();
        if (BusinessScope::can($user, 'projects.manage') || BusinessScope::can($user, 'tasks.manage')) {
            return;
        }
        if (!Project::findOrFail($projectId)->involves($user->id)) {
            throw ValidationException::withMessages(['project_id' => ['You are not part of this project.']]);
        }
    }

    private function tellAssignee(Task $task, User $by): void
    {
        if ($task->assignee_id && $task->assignee_id !== $by->id) {
            $due = $task->due_date ? ' Due ' . $task->due_date->format('M j') . '.' : '';
            $this->notify->user(User::find($task->assignee_id), app('current_business'), "New task: {$task->title}",
                "{$by->name} gave you this task.{$due}", "/app/tasks/{$task->id}");
        }
    }
}
