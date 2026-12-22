<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Bom;
use App\Models\ProductionOrder;
use App\Services\ManufacturingService;
use App\Services\AuditService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Bills of materials: the recipe for one batch of a product. */
class BomController extends CrudController
{
    protected string $model = Bom::class;
    protected string $module = 'manufacturing';
    protected array $with = ['product:id,name,sku,sell_price,cost_price,unit_id', 'lines.product:id,name,sku,cost_price,unit_id'];
    protected array $filters = ['product_id', 'active'];

    public function __construct(AuditService $audit, private ManufacturingService $manufacturing)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->withCount('lines');
    }

    protected function present(Model $record): array
    {
        /** @var Bom $record */
        return $record->toArray() + ['cost' => $this->manufacturing->bomCost($record)];
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $req = $record ? 'sometimes' : 'required';
        $stocked = Rule::exists('products', 'id')->where('business_id', app('current_business')->id)->whereNull('deleted_at');
        return [
            'product_id'         => [$req, $stocked],
            'name'               => [$req, 'string', 'max:120'],
            'output_quantity'    => 'sometimes|numeric|min:0.001|max:999999',
            'extra_cost'         => 'sometimes|numeric|min:0|max:99999999',
            'notes'              => 'nullable|string|max:2000',
            'active'             => 'sometimes|boolean',
            'lines'              => [$req, 'array', 'min:1', 'max:100'],
            'lines.*.product_id' => ['required', $stocked],
            'lines.*.quantity'   => 'required|numeric|min:0.001|max:999999',
            'lines.*.note'       => 'nullable|string|max:160',
        ];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules($request));
        $bom = $this->manufacturing->saveBom($data);
        $this->audit->record('create', $this->module, $bom->id, null, $data);
        return response()->json(['success' => true, 'message' => 'Bill of materials saved.', 'data' => $this->present($this->query($request)->findOrFail($bom->id))], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        /** @var Bom $bom */
        $bom = $this->find($request, $id);
        $old = $bom->toArray();
        $data = $request->validate($this->rules($request, $bom));
        $this->manufacturing->saveBom($data, $bom);
        $this->audit->record('update', $this->module, $bom->id, $old, $data);
        return response()->json(['success' => true, 'message' => 'Bill of materials saved.', 'data' => $this->present($this->query($request)->findOrFail($bom->id))]);
    }

    protected function beforeDelete(Model $record): ?string
    {
        return ProductionOrder::where('bom_id', $record->id)->whereIn('status', ['draft', 'in_progress'])->exists()
            ? 'A production run still uses this bill of materials. Finish or cancel it first.'
            : null;
    }
}
