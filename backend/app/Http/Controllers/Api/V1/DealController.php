<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Deal;
use App\Models\PipelineStage;
use App\Services\AuditService;
use App\Services\CrmService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DealController extends CrudController
{
    protected string $model = Deal::class;
    protected string $module = 'crm';
    protected array $searchable = ['title'];
    protected array $filters = ['status', 'stage_id', 'owner_id', 'customer_id'];
    protected string $orderBy = 'updated_at';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private CrmService $crm)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->with(['stage:id,name,kind,probability', 'customer:id,name,phone', 'owner:id,first_name,last_name']);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'title'          => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'customer_id'    => ['nullable', $this->inBusiness('customers')],
            'lead_id'        => ['nullable', $this->inBusiness('leads')],
            'stage_id'       => [$record ? 'sometimes' : 'nullable', $this->inBusiness('pipeline_stages')],
            'value'          => 'numeric|min:0',
            'expected_close' => 'nullable|date',
            'owner_id'       => ['nullable', \Illuminate\Validation\Rule::exists('tenant_users', 'user_id')->where('tenant_id', app('current_business')->tenant_id)],
            'notes'          => 'nullable|string',
            'lost_reason'    => 'nullable|string|max:255',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (!$record) {
            $this->crm->ensureStages(app('current_business'));
            $data['stage_id'] ??= PipelineStage::where('kind', 'open')->orderBy('position')->value('id');
            $data['owner_id'] ??= $request->user()->id;
        }
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        // A stage change through edit closes or reopens the deal the same way a move does.
        if (isset($data['stage_id'])) {
            $this->crm->moveDeal($record, PipelineStage::findOrFail($data['stage_id']), $data['lost_reason'] ?? null);
        }
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $deal = $this->find($request, $id)->load(['activities.assignee:id,first_name,last_name', 'quotations:id,deal_id,number,status,total,quote_date', 'lead:id,name,source']);
        return response()->json(['success' => true, 'data' => $deal]);
    }

    /** The kanban: every stage with its open deals, plus deals closed in the last 30 days. */
    public function board(Request $request): JsonResponse
    {
        $this->crm->ensureStages(app('current_business'));
        $deals = $this->query($request)
            ->when($request->boolean('mine'), fn ($q) => $q->where('owner_id', $request->user()->id))
            ->where(fn ($q) => $q->where('status', 'open')->orWhere('closed_at', '>=', now()->subDays(30)))
            ->orderBy('expected_close')->get()->groupBy('stage_id');

        $stages = PipelineStage::orderBy('position')->get()->map(fn ($s) => [
            'id' => $s->id, 'name' => $s->name, 'kind' => $s->kind, 'probability' => $s->probability,
            'value' => round((float) ($deals[$s->id] ?? collect())->sum('value'), 2),
            'deals' => ($deals[$s->id] ?? collect())->values(),
        ]);
        $open = Deal::where('status', 'open')->with('stage:id,probability')->get();

        return response()->json(['success' => true, 'data' => [
            'stages' => $stages,
            'open_value' => round((float) $open->sum('value'), 2),
            'weighted_value' => round((float) $open->sum(fn ($d) => (float) $d->value * ($d->stage?->probability ?? 0) / 100), 2),
        ]]);
    }

    public function move(Request $request, string $id): JsonResponse
    {
        $deal = $this->find($request, $id);
        $data = $request->validate([
            'stage_id'    => ['required', $this->inBusiness('pipeline_stages')],
            'lost_reason' => 'nullable|string|max:255',
        ]);
        $deal = $this->crm->moveDeal($deal, PipelineStage::findOrFail($data['stage_id']), $data['lost_reason'] ?? null);
        $this->audit->record('update', 'crm', $deal->id, null, ['stage' => $deal->stage->name]);

        return response()->json(['success' => true, 'message' => "Moved to {$deal->stage->name}.", 'data' => $deal]);
    }
}
