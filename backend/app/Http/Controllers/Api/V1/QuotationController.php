<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Quotation;
use App\Services\AuditService;
use App\Services\CrmService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class QuotationController extends Controller
{
    public function __construct(private CrmService $crm, private AuditService $audit) {}

    private function exists(string $table): \Illuminate\Validation\Rules\Exists
    {
        return Rule::exists($table, 'id')->where('business_id', app('current_business')->id);
    }

    private function rules(bool $update = false): array
    {
        return [
            'customer_id'        => [$update ? 'sometimes' : 'required', $this->exists('customers')],
            'deal_id'            => ['nullable', $this->exists('deals')],
            'quote_date'         => 'nullable|date',
            'valid_until'        => 'nullable|date|after_or_equal:quote_date',
            'discount'           => 'nullable|numeric|min:0',
            'notes'              => 'nullable|string',
            'terms'              => 'nullable|string',
            'items'              => [$update ? 'sometimes' : 'required', 'array', 'min:1'],
            'items.*.product_id' => ['required', $this->exists('products')],
            'items.*.quantity'   => 'required|numeric|gt:0',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.discount'   => 'nullable|numeric|min:0',
        ];
    }

    public function index(Request $request): JsonResponse
    {
        $status = $request->query('status');
        $page = Quotation::with(['customer:id,name', 'deal:id,title'])
            ->when($status === 'open', fn ($q) => $q->whereIn('status', ['draft', 'sent']))
            ->when($status === 'expired', fn ($q) => $q->whereIn('status', ['draft', 'sent'])->whereDate('valid_until', '<', now()->toDateString()))
            ->when($status && !in_array($status, ['open', 'expired'], true), fn ($q) => $q->where('status', $status))
            ->when($request->query('customer_id'), fn ($q, $v) => $q->where('customer_id', $v))
            ->when($request->query('search'), fn ($q, $v) => $q->where(fn ($w) => $w->whereRaw('LOWER(number) LIKE ?', ['%' . strtolower($v) . '%'])
                ->orWhereHas('customer', fn ($c) => $c->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($v) . '%']))))
            ->orderByDesc('id')
            ->paginate(min((int) $request->query('per_page', 15), 100));

        return response()->json(['success' => true, 'data' => $page->items(), 'meta' => [
            'current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total(),
        ]]);
    }

    public function show(string $id): JsonResponse
    {
        return response()->json(['success' => true, 'data' => Quotation::with(['items', 'customer', 'deal:id,title', 'order:id,number,status', 'creator:id,first_name,last_name', 'business'])->findOrFail($id)]);
    }

    public function store(Request $request): JsonResponse
    {
        $quote = $this->crm->saveQuotation(app('current_business'), $request->validate($this->rules()));
        $this->audit->record('create', 'quotations', $quote->id, null, ['number' => $quote->number, 'total' => $quote->total]);
        return response()->json(['success' => true, 'message' => "Quotation {$quote->number} saved.", 'data' => $quote], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $quote = $this->crm->saveQuotation(app('current_business'), $request->validate($this->rules(true)), Quotation::findOrFail($id));
        $this->audit->record('update', 'quotations', $quote->id, null, ['total' => $quote->total]);
        return response()->json(['success' => true, 'message' => 'Quotation updated.', 'data' => $quote]);
    }

    public function destroy(string $id): JsonResponse
    {
        $quote = Quotation::findOrFail($id);
        if ($quote->status !== 'draft') {
            throw ValidationException::withMessages(['status' => ['Only draft quotations can be deleted. Mark it declined instead.']]);
        }
        $quote->delete();
        $this->audit->record('delete', 'quotations', $quote->id);
        return response()->json(['success' => true, 'message' => 'Quotation deleted.']);
    }

    public function status(Request $request, string $id, string $status): JsonResponse
    {
        abort_unless(in_array($status, ['sent', 'accepted', 'declined'], true), 404);
        $quote = $this->crm->setQuoteStatus(Quotation::findOrFail($id), $status);
        $this->audit->record('update', 'quotations', $quote->id, null, ['status' => $status]);
        $msg = ['sent' => 'Marked as sent to the customer.', 'accepted' => 'Accepted. Turn it into an order when you are ready.', 'declined' => 'Marked declined.'][$status];
        return response()->json(['success' => true, 'message' => $msg, 'data' => $quote]);
    }

    public function convert(Request $request, string $id): JsonResponse
    {
        $data = $request->validate(['complete' => 'boolean', 'due_date' => 'nullable|date']);
        $quote = Quotation::with(['items', 'deal'])->findOrFail($id);
        $order = $this->crm->convertQuotation(app('current_business'), $quote, (bool) ($data['complete'] ?? true), $data['due_date'] ?? null);
        $this->audit->record('update', 'quotations', $quote->id, null, ['converted_to' => $order->number]);
        $msg = $order->status === 'completed' ? "Invoiced as {$order->number}. Stock went out and the customer owes it." : "Draft order {$order->number} created.";
        return response()->json(['success' => true, 'message' => $msg, 'data' => $order]);
    }
}
