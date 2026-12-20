<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Supplier;
use App\Models\SupplierBill;
use App\Services\AuditService;
use App\Services\PurchasingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SupplierBillController extends Controller
{
    public function __construct(private PurchasingService $purchasing, private AuditService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $page = SupplierBill::query()
            ->with(['supplier:id,name', 'purchaseOrder:id,number'])
            ->when($request->query('status'), fn ($q, $v) => $q->whereIn('status', explode(',', $v)))
            ->when($request->query('supplier_id'), fn ($q, $v) => $q->where('supplier_id', $v))
            ->when($request->boolean('overdue'), fn ($q) => $q->where('status', '!=', 'paid')->whereDate('due_date', '<', now()->toDateString()))
            ->when($request->query('search'), fn ($q, $v) => $q->where(fn ($w) => $w
                ->whereRaw('LOWER(number) LIKE ?', ['%' . strtolower($v) . '%'])
                ->orWhereRaw('LOWER(supplier_reference) LIKE ?', ['%' . strtolower($v) . '%'])))
            ->orderByDesc('bill_date')->orderByDesc('id')
            ->paginate(min((int) $request->query('per_page', 15), 100));

        return response()->json([
            'success' => true,
            'data'    => $page->items(),
            'meta'    => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
        ]);
    }

    public function show(string $id): JsonResponse
    {
        $bill = SupplierBill::with(['supplier', 'purchaseOrder:id,number', 'account:id,code,name', 'payments.payer:id,first_name,last_name'])->findOrFail($id);

        return response()->json(['success' => true, 'data' => $bill]);
    }

    /** A bill without a purchase order: services, rent, repairs. */
    public function store(Request $request): JsonResponse
    {
        $business = app('current_business');
        $data = $request->validate([
            'supplier_id'        => ['required', Rule::exists('suppliers', 'id')->where('business_id', $business->id)],
            'account_id'         => ['required', Rule::exists('accounts', 'id')->where('business_id', $business->id)->whereIn('type', ['expense', 'asset'])],
            'total'              => 'required|numeric|gt:0',
            'bill_date'          => 'nullable|date',
            'due_date'           => 'nullable|date',
            'supplier_reference' => 'nullable|string|max:255',
            'description'        => 'nullable|string|max:500',
        ]);
        $bill = $this->purchasing->directBill($business, Supplier::findOrFail($data['supplier_id']), $data);
        $this->audit->record('create', 'purchasing', $bill->id, null, ['bill' => $bill->number, 'total' => $bill->total]);

        return response()->json(['success' => true, 'message' => "Bill {$bill->number} recorded.", 'data' => $bill], 201);
    }

    public function pay(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'amount'    => 'required|numeric|gt:0',
            'method'    => 'required|in:cash,bank,mobile,cheque,other',
            'reference' => 'nullable|string|max:255',
            'date'      => 'nullable|date',
        ]);
        $payment = $this->purchasing->pay(SupplierBill::findOrFail($id), (float) $data['amount'], $data['method'], $data['reference'] ?? null, $data['date'] ?? null);
        $this->audit->record('payment', 'purchasing', (int) $id, null, $data);

        return response()->json(['success' => true, 'message' => 'Payment recorded.', 'data' => $payment], 201);
    }
}
