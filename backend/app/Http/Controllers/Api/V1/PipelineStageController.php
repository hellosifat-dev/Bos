<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\PipelineStage;
use App\Services\CrmService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

class PipelineStageController extends CrudController
{
    protected string $model = PipelineStage::class;
    protected string $module = 'crm';
    protected string $orderBy = 'position';

    protected function query(Request $request): Builder
    {
        app(CrmService::class)->ensureStages(app('current_business'));
        return parent::query($request)->withCount(['deals' => fn ($q) => $q->where('status', 'open')]);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'        => [$record ? 'sometimes' : 'required', 'string', 'max:64'],
            'position'    => 'integer|min:0|max:100',
            'probability' => 'integer|min:0|max:100',
            'kind'        => 'in:open,won,lost',
        ];
    }

    protected function beforeDelete(Model $record): ?string
    {
        if ($record->deals()->exists()) {
            return 'Move the deals in this stage to another stage first.';
        }
        if ($record->kind !== 'open' && PipelineStage::where('kind', $record->kind)->count() === 1) {
            return "The pipeline needs one {$record->kind} stage.";
        }
        return null;
    }
}
