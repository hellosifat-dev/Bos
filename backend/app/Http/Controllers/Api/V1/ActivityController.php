<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Activity;
use App\Services\AuditService;
use App\Services\CrmService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ActivityController extends CrudController
{
    protected string $model = Activity::class;
    protected string $module = 'crm';
    protected array $searchable = ['title'];
    protected array $filters = ['type', 'assigned_to'];
    protected string $orderBy = 'due_at';

    public function __construct(AuditService $audit, private CrmService $crm)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        $q = parent::query($request)->with(['assignee:id,first_name,last_name', 'subject']);
        if ($request->filled('subject_type') && isset(Activity::SUBJECTS[$request->query('subject_type')])) {
            $q->where('subject_type', Activity::SUBJECTS[$request->query('subject_type')])->where('subject_id', $request->query('subject_id'));
        }
        if ($request->boolean('mine')) {
            $q->where('assigned_to', $request->user()->id);
        }
        return match ($request->query('view')) {
            'overdue'  => $q->whereNull('done_at')->where('due_at', '<', now()),
            'today'    => $q->whereNull('done_at')->whereBetween('due_at', [now()->startOfDay(), now()->endOfDay()]),
            'upcoming' => $q->whereNull('done_at')->where('due_at', '>', now()->endOfDay()),
            'open'     => $q->whereNull('done_at'),
            'done'     => $q->whereNotNull('done_at'),
            default    => $q,
        };
    }

    protected function present(Model $record): array
    {
        $type = array_search($record->subject_type, Activity::SUBJECTS, true) ?: null;
        $name = $record->subject?->title ?? $record->subject?->name ?? null;
        return $record->toArray() + ['subject_kind' => $type, 'subject_name' => $name, 'subject' => null];
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $kind = $request->input('subject_type');
        $table = ['lead' => 'leads', 'deal' => 'deals', 'customer' => 'customers'][$kind] ?? null;
        return [
            'subject_type' => 'nullable|in:lead,deal,customer',
            'subject_id'   => $table ? ['required', $this->inBusiness($table)] : 'nullable|prohibited',
            'type'         => 'in:call,meeting,email,task,note',
            'title'        => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'notes'        => 'nullable|string',
            'due_at'       => 'nullable|date',
            'assigned_to'  => ['nullable', \Illuminate\Validation\Rule::exists('tenant_users', 'user_id')->where('tenant_id', app('current_business')->tenant_id)],
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (isset($data['subject_type'])) {
            $data['subject_type'] = Activity::SUBJECTS[$data['subject_type']];
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
            $data['assigned_to'] ??= $request->user()->id;
            if (($data['type'] ?? null) === 'note') {
                $data['done_at'] = now();
            }
        }
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        if (array_key_exists('assigned_to', $data) && ($record->wasRecentlyCreated || $record->wasChanged('assigned_to'))) {
            $this->crm->notifyAssignee($record->load('assignee'));
        }
    }

    public function complete(Request $request, string $id): JsonResponse
    {
        $activity = $this->find($request, $id);
        $done = $request->boolean('undo') ? null : now();
        $activity->update(['done_at' => $done]);

        return response()->json(['success' => true, 'message' => $done ? 'Marked done.' : 'Opened again.', 'data' => $this->present($activity)]);
    }
}
