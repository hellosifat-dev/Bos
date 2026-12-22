<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ProductionOrder;
use App\Services\AuditService;
use App\Services\ManufacturingService;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Production runs: plan, start, finish (stock out and in) or cancel. */
class ProductionController extends Controller
{
    private const WITH = [
        'product:id,name,sku,unit_id,cost_price,sell_price', 'warehouse:id,name', 'bom:id,name,output_quantity',
        'assignee:id,first_name,last_name', 'lines.product:id,name,sku,cost_price,unit_id',
    ];

    public function __construct(private ManufacturingService $manufacturing, private AuditService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $q = ProductionOrder::with(['product:id,name,sku', 'warehouse:id,name', 'assignee:id,first_name,last_name'])
            ->when($request->query('status'), fn ($q, $v) => $q->where('status', $v))
            ->when($request->query('product_id'), fn ($q, $v) => $q->where('product_id', $v))
            ->when($request->query('search'), fn ($q, $v) => $q->where(fn ($w) => $w->where('number', 'like', "%{$v}%")
                ->orWhereHas('product', fn ($p) => $p->where('name', 'like', "%{$v}%"))))
            ->orderByRaw("CASE status WHEN 'in_progress' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END")
            ->orderByDesc('id');
        $page = $q->paginate(min((int) $request->query('per_page', 25), 100));

        $counts = ProductionOrder::query()->selectRaw('status, COUNT(*) as n')->groupBy('status')->pluck('n', 'status');
        $month = ProductionOrder::where('status', 'completed')->where('completed_at', '>=', now(app('current_business')->timezone ?: config('app.timezone'))->startOfMonth()->utc());

        return response()->json([
            'success' => true,
            'data'    => $page->items(),
            'meta'    => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'summary' => [
                'draft'        => (int) ($counts['draft'] ?? 0),
                'in_progress'  => (int) ($counts['in_progress'] ?? 0),
                'done_month'   => (clone $month)->count(),
                'value_month'  => round((float) (clone $month)->selectRaw('SUM(produced_quantity * unit_cost) as v')->value('v'), 2),
            ],
        ]);
    }

    public function show(string $id): JsonResponse
    {
        $order = ProductionOrder::with(self::WITH)->findOrFail($id);
        return response()->json(['success' => true, 'data' => $order->toArray() + [
            'shortages' => in_array($order->status, ['draft', 'in_progress'], true) ? $this->manufacturing->shortages($order) : [],
        ]]);
    }

    public function store(Request $request): JsonResponse
    {
        $business = app('current_business');
        $inBusiness = fn ($table) => Rule::exists($table, 'id')->where('business_id', $business->id);
        $data = $request->validate([
            'bom_id'             => ['nullable', $inBusiness('boms')],
            'product_id'         => ['required_without:bom_id', 'nullable', $inBusiness('products')],
            'warehouse_id'       => ['required', $inBusiness('warehouses')],
            'quantity'           => 'required|numeric|min:0.001|max:999999',
            'planned_for'        => 'nullable|date',
            'extra_cost'         => 'nullable|numeric|min:0|max:99999999',
            'assigned_to'        => ['nullable', BusinessScope::member()],
            'branch_id'          => ['nullable', $inBusiness('branches')],
            'notes'              => 'nullable|string|max:2000',
            'lines'              => 'required_without:bom_id|array|max:100',
            'lines.*.product_id' => ['required', $inBusiness('products')],
            'lines.*.quantity'   => 'required|numeric|min:0.001',
        ]);
        $order = $this->manufacturing->plan($business, $data);
        $this->audit->record('create', 'manufacturing', $order->id, null, $data);

        return response()->json(['success' => true, 'message' => "Production run {$order->number} planned.", 'data' => $order->load(self::WITH)], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        ProductionOrder::findOrFail($id);
        $data = $request->validate([
            'planned_for' => 'nullable|date',
            'assigned_to' => ['nullable', BusinessScope::member()],
            'extra_cost'  => 'sometimes|numeric|min:0|max:99999999',
            'notes'       => 'nullable|string|max:2000',
        ]);
        // Checked under the lock complete() takes, so the cost of a run that just closed cannot change.
        $order = DB::transaction(function () use ($id, $data) {
            $order = ProductionOrder::lockForUpdate()->findOrFail($id);
            if (!in_array($order->status, ['draft', 'in_progress'], true)) {
                throw ValidationException::withMessages(['status' => ['This run is closed.']]);
            }
            $order->update($data);
            return $order;
        });
        return response()->json(['success' => true, 'message' => 'Saved.', 'data' => $order->load(self::WITH)]);
    }

    public function start(string $id): JsonResponse
    {
        $order = $this->manufacturing->start(ProductionOrder::findOrFail($id));
        $this->audit->record('start', 'manufacturing', $order->id, null, null);
        return response()->json(['success' => true, 'message' => 'Production started.', 'data' => $order->load(self::WITH)]);
    }

    public function complete(Request $request, string $id): JsonResponse
    {
        $order = ProductionOrder::findOrFail($id);
        $data = $request->validate([
            'produced_quantity'     => 'nullable|numeric|min:0.001|max:999999',
            'extra_cost'            => 'nullable|numeric|min:0|max:99999999',
            'lines'                 => 'nullable|array',
            'lines.*.id'            => ['required', Rule::exists('production_order_lines', 'id')->where('production_order_id', $order->id)],
            'lines.*.used_quantity' => 'required|numeric|min:0|max:999999',
        ]);
        $order = $this->manufacturing->complete($order, $data);
        $this->audit->record('complete', 'manufacturing', $order->id, null, $data);
        $qty = rtrim(rtrim(number_format((float) $order->produced_quantity, 3, '.', ''), '0'), '.');

        return response()->json(['success' => true, 'message' => "{$qty} × {$order->product->name} added to stock.", 'data' => $order->load(self::WITH)]);
    }

    public function cancel(string $id): JsonResponse
    {
        $order = $this->manufacturing->cancel(ProductionOrder::findOrFail($id));
        $this->audit->record('cancel', 'manufacturing', $order->id, null, null);
        return response()->json(['success' => true, 'message' => 'Production run cancelled.', 'data' => $order]);
    }
}
