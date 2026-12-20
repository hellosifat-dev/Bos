<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Project;
use App\Models\Task;
use App\Models\TimeLog;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Projects. People who manage projects see them all; everyone else sees the
 * projects they run, created or are a member of.
 */
class ProjectController extends CrudController
{
    protected string $model = Project::class;
    protected string $module = 'projects';
    protected array $searchable = ['name', 'code'];
    protected array $filters = ['status', 'customer_id', 'manager_id'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    protected function query(Request $request): Builder
    {
        $user = $request->user();
        return parent::query($request)
            ->with(['manager:id,first_name,last_name', 'customer:id,name', 'members:id,first_name,last_name'])
            ->withCount(['tasks', 'tasks as done_tasks_count' => fn ($q) => $q->where('status', 'done'),
                'tasks as late_tasks_count' => fn ($q) => $q->where('status', '!=', 'done')->whereDate('due_date', '<', now()->toDateString())])
            ->when(!BusinessScope::can($user, 'projects.manage'), fn ($q) => $q->where(function ($w) use ($user) {
                $w->where('manager_id', $user->id)->orWhere('created_by', $user->id)
                    ->orWhereHas('members', fn ($m) => $m->where('users.id', $user->id));
            }));
    }

    /** Projects this person may see. */
    public function visible(Request $request): Builder
    {
        return $this->query($request);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'         => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'code'         => 'nullable|string|max:20',
            'customer_id'  => ['nullable', $this->inBusiness('customers')],
            'manager_id'   => ['nullable', BusinessScope::member()],
            'status'       => 'in:' . implode(',', Project::STATUSES),
            'start_date'   => 'nullable|date',
            'due_date'     => 'nullable|date|after_or_equal:start_date',
            'budget'       => 'nullable|numeric|min:0',
            'color'        => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'description'  => 'nullable|string',
            'member_ids'   => 'sometimes|array|max:100',
            'member_ids.*' => [BusinessScope::member()],
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (!$record) {
            $data['created_by'] = $request->user()->id;
            $data['manager_id'] ??= $request->user()->id;
        }
        unset($data['member_ids']);
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        if ($request->has('member_ids')) {
            $record->members()->sync(array_unique(array_map('intval', (array) $request->input('member_ids', []))));
        }
    }

    protected function present(Model $record): array
    {
        $row = $record->toArray();
        $row['progress'] = $record->tasks_count ? (int) round(100 * $record->done_tasks_count / $record->tasks_count) : 0;
        $row['minutes_logged'] = (int) TimeLog::where('project_id', $record->id)->sum('minutes');
        $row['member_ids'] = $record->members->pluck('id')->all();
        return $row;
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->tasks()->where('status', '!=', 'done')->exists()
            ? 'This project still has open tasks. Finish or delete them, or mark the project cancelled.'
            : null;
    }

    /** Hours per person and per week, for the project page. */
    public function summary(Request $request, string $id)
    {
        $project = $this->find($request, $id);

        $byPerson = TimeLog::where('project_id', $project->id)->with('user:id,first_name,last_name')
            ->selectRaw('user_id, SUM(minutes) as minutes')->groupBy('user_id')->get()
            ->map(fn ($r) => ['user' => $r->user?->only(['id', 'first_name', 'last_name']), 'minutes' => (int) $r->minutes])->values();

        $byStatus = Task::where('project_id', $project->id)->selectRaw('status, COUNT(*) as n')->groupBy('status')->pluck('n', 'status');

        return response()->json(['success' => true, 'data' => [
            'by_person' => $byPerson,
            'by_status' => collect(Task::STATUSES)->mapWithKeys(fn ($s) => [$s => (int) ($byStatus[$s] ?? 0)]),
        ]]);
    }
}
