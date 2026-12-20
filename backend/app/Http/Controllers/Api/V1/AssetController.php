<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Asset;
use App\Models\DepreciationRun;
use App\Models\Employee;
use App\Services\AssetService;
use App\Services\AuditService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Office assets register. */
class AssetController extends CrudController
{
    protected string $model = Asset::class;
    protected string $module = 'assets';
    protected array $searchable = ['name', 'tag', 'serial_number', 'category'];
    protected array $filters = ['status', 'category', 'employee_id', 'branch_id'];
    protected string $orderBy = 'sequence';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private AssetService $assets)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->with(['employee:id,name,employee_code', 'branch:id,name']);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $req = $record ? 'sometimes' : 'required';
        return [
            'name'               => [$req, 'string', 'max:255'],
            'tag'                => ['nullable', 'string', 'max:20', $this->uniqueInBusiness('assets', 'tag', $record)],
            'category'           => 'nullable|string|max:64',
            'serial_number'      => 'nullable|string|max:255',
            'branch_id'          => ['nullable', \App\Support\BusinessScope::branch()],
            'location'           => 'nullable|string|max:255',
            'purchase_date'      => [$record ? 'prohibited' : 'required', 'date', 'before_or_equal:today'],
            'cost'               => [$record ? 'prohibited' : 'required', 'numeric', 'min:0'],
            // On edit, prepare() caps salvage at the stored cost.
            'salvage_value'      => $record ? 'nullable|numeric|min:0' : 'nullable|numeric|min:0|lte:cost',
            'useful_life_months' => 'nullable|integer|min:1|max:600',
            'notes'              => 'nullable|string',
            'paid_from'          => [$record ? 'prohibited' : 'nullable', 'in:none,cash,bank,payable,opening'],
        ];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules($request));
        $paidFrom = $data['paid_from'] ?? 'none';
        unset($data['paid_from']);
        $asset = $this->assets->create(app('current_business'), array_filter($data, fn ($v) => $v !== null), $paidFrom);
        $this->audit->record('create', $this->module, $asset->id, null, $data);
        return response()->json(['success' => true, 'message' => 'Asset added.', 'data' => $this->present($this->find($request, $asset->id))], 201);
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        // Salvage and life can change only before the first depreciation.
        if ($record && (float) $record->accumulated_depreciation > 0) {
            unset($data['salvage_value'], $data['useful_life_months']);
        }
        if (isset($data['salvage_value']) && (float) $data['salvage_value'] > (float) $record?->cost) {
            $data['salvage_value'] = $record->cost;
        }
        return $data;
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $asset = $this->find($request, $id)->load(['assignments.employee:id,name,employee_code', 'maintenance']);
        return response()->json(['success' => true, 'data' => $this->present($asset) + [
            'assignments' => $asset->assignments, 'maintenance' => $asset->maintenance,
        ]]);
    }

    public function assign(Request $request, string $id): JsonResponse
    {
        $asset = $this->find($request, $id);
        $data = $request->validate([
            'employee_id' => ['required', $this->inBusiness('employees')],
            'date'        => 'required|date',
            'condition'   => 'nullable|string|max:255',
        ]);
        $this->assets->assign($asset, Employee::findOrFail($data['employee_id']), $data['date'], $data['condition'] ?? null, $request->user()->id);
        $this->audit->record('assign', $this->module, $asset->id, null, $data);
        return $this->show($request, $id);
    }

    public function takeBack(Request $request, string $id): JsonResponse
    {
        $asset = $this->find($request, $id);
        $data = $request->validate([
            'date'      => 'required|date',
            'condition' => 'nullable|string|max:255',
            'status'    => 'nullable|in:in_store,repair',
        ]);
        $this->assets->takeBack($asset, $data['date'], $data['condition'] ?? null, $data['status'] ?? 'in_store', $request->user()->id);
        $this->audit->record('return', $this->module, $asset->id, null, $data);
        return $this->show($request, $id);
    }

    public function maintenance(Request $request, string $id): JsonResponse
    {
        $asset = $this->find($request, $id);
        $data = $request->validate([
            'date'        => 'required|date|before_or_equal:today',
            'description' => 'required|string|max:255',
            'vendor'      => 'nullable|string|max:255',
            'cost'        => 'nullable|numeric|min:0',
            'paid_from'   => 'nullable|in:none,cash,bank,payable',
            'back_in_store' => 'boolean',
        ]);
        $paidFrom = $data['paid_from'] ?? 'none';
        $back = (bool) ($data['back_in_store'] ?? false);
        unset($data['paid_from'], $data['back_in_store']);
        $this->assets->maintenance(app('current_business'), $asset, $data + ['cost' => $data['cost'] ?? 0], $paidFrom, $request->user()->id);
        if ($back && $asset->status === 'repair') {
            $asset->update(['status' => 'in_store']);
        }
        return $this->show($request, $id);
    }

    public function retire(Request $request, string $id): JsonResponse
    {
        $asset = $this->find($request, $id);
        $data = $request->validate(['date' => 'required|date|before_or_equal:today']);
        $this->assets->retire(app('current_business'), $asset, $data['date']);
        $this->audit->record('retire', $this->module, $asset->id, null, $data);
        return $this->show($request, $id);
    }

    protected function beforeDelete(Model $record): ?string
    {
        if ($record->capitalized || (float) $record->accumulated_depreciation > 0) {
            return 'This asset is in the books. Retire it instead of deleting it.';
        }
        return $record->status === 'assigned' ? 'Take it back first.' : null;
    }

    public function stats(Request $request): JsonResponse
    {
        $rows = Asset::where('status', '!=', 'retired')->get();
        return response()->json(['success' => true, 'data' => [
            'count'       => $rows->count(),
            'assigned'    => $rows->where('status', 'assigned')->count(),
            'in_repair'   => $rows->where('status', 'repair')->count(),
            'cost'        => round($rows->sum(fn ($a) => (float) $a->cost), 2),
            'book_value'  => round($rows->sum(fn ($a) => $a->book_value), 2),
            'monthly'     => round($rows->sum(fn ($a) => $a->monthly_depreciation), 2),
            'categories'  => Asset::whereNotNull('category')->distinct()->orderBy('category')->pluck('category'),
            'last_run'    => DepreciationRun::latest('period')->first(),
        ]]);
    }

    public function depreciationPreview(Request $request): JsonResponse
    {
        $data = $request->validate(['period' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/']]);
        return response()->json(['success' => true, 'data' => $this->assets->preview($data['period'])]);
    }

    public function depreciationRuns(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => DepreciationRun::latest('period')->limit(36)->get()]);
    }

    public function runDepreciation(Request $request): JsonResponse
    {
        $data = $request->validate(['period' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/']]);
        $run = $this->assets->run(app('current_business'), $data['period'], $request->user()->id);
        $this->audit->record('depreciate', $this->module, $run->id, null, $data);
        return response()->json(['success' => true, 'message' => "Depreciation for {$run->period} posted.", 'data' => $run], 201);
    }
}
