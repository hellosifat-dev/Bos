<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\PurchaseOrder;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Services\PurchasingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PurchaseOrderController extends Controller
{
    public function __construct(private PurchasingService $purchasing, private AuditService $audit, private NotifyService $notify) {}

    private function exists(string $table): \Illuminate\Validation\Rules\Exists
    {
        return Rule::exists($table, 'id')->where('business_id', app('current_business')->id);
    }

    private function rules(bool $update = false): array
    {
        $req = $update ? 'sometimes' : 'required';
        return [
            'supplier_id'        => [$req, $this->exists('suppliers')],
            'warehouse_id'       => ['nullable', $this->exists('warehouses')],
            'order_date'         => 'nullable|date',
            'expected_date'      => 'nullable|date',
            'notes'              => 'nullable|string',
            'items'              => [$req, 'array', 'min:1', 'max:200'],
            'items.*.product_id' => ['required', $this->exists('products')],
            'items.*.quantity'   => 'required|numeric|gt:0',
            'items.*.unit_cost'  => 'nullable|numeric|min:0',
        ];
    }

    public function index(Request $request): JsonResponse
    {
        $page = PurchaseOrder::query()
            ->with(['supplier:id,name', 'warehouse:id,name'])
            ->withCount('items')
            ->when($request->query('status'), fn ($q, $v) => $q->whereIn('status', explode(',', $v)))
            ->when($request->query('supplier_id'), fn ($q, $v) => $q->where('supplier_id', $v))
            ->when($request->query('date_from'), fn ($q, $v) => $q->whereDate('order_date', '>=', $v))
            ->when($request->query('date_to'), fn ($q, $v) => $q->whereDate('order_date', '<=', $v))
            ->when($request->query('search'), fn ($q, $v) => $q->whereRaw('LOWER(number) LIKE ?', ['%' . strtolower($v) . '%']))
            ->orderByDesc('id')
            ->paginate(min((int) $request->query('per_page', 15), 100));

        return response()->json([
            'success' => true,
            'data'    => $page->items(),
            'meta'    => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
        ]);
    }

    public function show(string $id): JsonResponse
    {
        $order = PurchaseOrder::with([
            'items', 'supplier', 'warehouse:id,name', 'creator:id,first_name,last_name', 'approver:id,first_name,last_name',
            'bills' => fn ($q) => $q->orderBy('id'),
        ])->findOrFail($id);

        return response()->json(['success' => true, 'data' => $order]);
    }

    public function store(Request $request): JsonResponse
    {
        $business = app('current_business');
        $order = $this->purchasing->createOrder($business, $request->validate($this->rules()));
        $this->audit->record('create', 'purchasing', $order->id, null, ['number' => $order->number, 'total' => $order->total]);
        $this->notify->permission($business, 'purchasing.approve', "Purchase order {$order->number} needs approval",
            ($order->supplier?->name ?? 'Supplier') . ' · ' . number_format((float) $order->total, 2), '/app/approvals', $request->user()->id, 'approval');

        return response()->json(['success' => true, 'message' => 'Purchase order created.', 'data' => $order], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $order = $this->purchasing->updateOrder(PurchaseOrder::findOrFail($id), $request->validate($this->rules(true)));
        $this->audit->record('update', 'purchasing', $order->id, null, ['total' => $order->total]);

        return response()->json(['success' => true, 'message' => 'Purchase order updated.', 'data' => $order]);
    }

    public function approve(string $id): JsonResponse
    {
        $order = $this->purchasing->approve(PurchaseOrder::findOrFail($id));
        $this->audit->record('approve', 'purchasing', $order->id);
        $this->tellCreator($order, 'approved');

        return response()->json(['success' => true, 'message' => 'Purchase order approved.', 'data' => $order]);
    }

    public function reject(string $id): JsonResponse
    {
        $order = $this->purchasing->reject(PurchaseOrder::findOrFail($id));
        $this->audit->record('reject', 'purchasing', $order->id);
        $this->tellCreator($order, 'rejected');

        return response()->json(['success' => true, 'message' => 'Purchase order rejected.', 'data' => $order]);
    }

    public function cancel(string $id): JsonResponse
    {
        $order = $this->purchasing->cancel(PurchaseOrder::findOrFail($id));
        $this->audit->record('cancel', 'purchasing', $order->id);

        return response()->json(['success' => true, 'message' => $order->status === 'received' ? 'Purchase order closed.' : 'Purchase order cancelled.', 'data' => $order]);
    }

    public function receive(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'lines'              => 'array',
            'lines.*.item_id'    => 'required|integer',
            'lines.*.quantity'   => 'required|numeric|min:0',
            'supplier_reference' => 'nullable|string|max:255',
            'bill_date'          => 'nullable|date',
        ]);
        $bill = $this->purchasing->receive(PurchaseOrder::findOrFail($id), $data['lines'] ?? [], $data);
        $this->audit->record('receive', 'purchasing', (int) $id, null, ['bill' => $bill->number, 'total' => $bill->total]);

        return response()->json(['success' => true, 'message' => "Goods received. Bill {$bill->number} raised.", 'data' => $bill], 201);
    }

    public function returnItems(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'lines'            => 'required|array|min:1',
            'lines.*.item_id'  => 'required|integer',
            'lines.*.quantity' => 'required|numeric|min:0',
            'reason'           => 'nullable|string|max:255',
        ]);
        $order = $this->purchasing->returnItems(PurchaseOrder::findOrFail($id), $data['lines'], $data['reason'] ?? null);
        $this->audit->record('return', 'purchasing', $order->id, null, $data);

        return response()->json(['success' => true, 'message' => 'Goods returned to the supplier.', 'data' => $order]);
    }

    private function tellCreator(PurchaseOrder $order, string $outcome): void
    {
        if ($order->created_by && (int) $order->created_by !== (int) auth()->id()) {
            $this->notify->user(\App\Models\User::find($order->created_by), app('current_business'),
                "Purchase order {$order->number} {$outcome}", $outcome === 'approved' ? 'You can receive the goods when they arrive.' : 'It will not go ahead.',
                "/app/purchase-orders/{$order->id}");
        }
    }
}
