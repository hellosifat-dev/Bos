<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DineTab;
use App\Models\DineTabItem;
use App\Models\DiningTable;
use App\Services\AuditService;
use App\Services\RestaurantService;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Floor plan, tabs, the kitchen queue and paying the bill. */
class RestaurantController extends Controller
{
    public function __construct(private RestaurantService $restaurant, private AuditService $audit) {}

    /** Every table with what is happening at it, plus open takeaway tabs. */
    public function floor(): JsonResponse
    {
        $open = DineTab::where('status', 'open')->with(['items.product:id,tax_rate', 'waiter:id,first_name,last_name'])->get();
        $byTable = $open->whereNotNull('table_id')->keyBy('table_id');

        $tables = DiningTable::where('active', true)->orderBy('position')->orderBy('name')->get()
            ->map(fn (DiningTable $t) => $t->toArray() + ['tab' => ($tab = $byTable->get($t->id)) ? $this->brief($tab) : null]);

        return response()->json(['success' => true, 'data' => [
            'tables'   => $tables->values(),
            'takeaway' => $open->whereNull('table_id')->sortBy('opened_at')->map(fn ($t) => $this->brief($t))->values(),
            'today'    => [
                'closed' => DineTab::where('status', 'closed')->where('closed_at', '>=', now()->startOfDay())->count(),
                'guests' => (int) DineTab::where('status', '!=', 'cancelled')->where('opened_at', '>=', now()->startOfDay())->sum('guests'),
            ],
        ]]);
    }

    public function open(Request $request): JsonResponse
    {
        $data = $request->validate([
            'table_id'    => ['nullable', Rule::exists('dining_tables', 'id')->where('business_id', app('current_business')->id)],
            'guests'      => 'nullable|integer|min:1|max:99',
            'label'       => 'nullable|string|max:60',
            'customer_id' => ['nullable', Rule::exists('customers', 'id')->where('business_id', app('current_business')->id)],
            'waiter_id'   => ['nullable', BusinessScope::member()],
            'notes'       => 'nullable|string|max:500',
        ]);
        $tab = $this->restaurant->open(app('current_business'), $data);
        $this->audit->record('create', 'tables', $tab->id, null, ['number' => $tab->number]);

        return response()->json(['success' => true, 'message' => 'Tab opened.', 'data' => $this->full($tab)], 201);
    }

    public function show(string $id): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->full(DineTab::findOrFail($id))]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $tab = DineTab::findOrFail($id);
        $data = $request->validate([
            'guests'      => 'sometimes|integer|min:1|max:99',
            'label'       => 'nullable|string|max:60',
            'customer_id' => ['nullable', Rule::exists('customers', 'id')->where('business_id', app('current_business')->id)],
            'waiter_id'   => ['nullable', BusinessScope::member()],
            'notes'       => 'nullable|string|max:500',
        ]);
        $tab->update($data);
        return response()->json(['success' => true, 'data' => $this->full($tab)]);
    }

    public function addItems(Request $request, string $id): JsonResponse
    {
        $tab = DineTab::findOrFail($id);
        $data = $request->validate([
            'items'              => 'required|array|min:1|max:50',
            'items.*.product_id' => ['required', Rule::exists('products', 'id')->where('business_id', app('current_business')->id)],
            'items.*.quantity'   => 'required|numeric|gt:0|max:999',
            'items.*.options'    => 'nullable|array|max:20',
            'items.*.options.*'  => 'string|max:40',
            'items.*.note'       => 'nullable|string|max:160',
            'send'               => 'boolean',
        ]);
        $this->restaurant->addItems($tab, $data['items']);
        if (!empty($data['send'])) {
            $this->restaurant->send($tab);
        }
        return response()->json(['success' => true, 'data' => $this->full($tab->refresh())]);
    }

    /** Remove a dish that has not gone to the kitchen yet. */
    public function removeItem(string $id, string $item): JsonResponse
    {
        $line = DineTabItem::where('tab_id', DineTab::findOrFail($id)->id)->findOrFail($item);
        abort_if($line->status !== 'new', 422, 'This dish is already with the kitchen. Void it instead.');
        $line->delete();
        return response()->json(['success' => true, 'data' => $this->full($line->tab)]);
    }

    public function send(string $id): JsonResponse
    {
        $tab = DineTab::findOrFail($id);
        $count = $this->restaurant->send($tab);
        return response()->json(['success' => true, 'message' => $count === 1 ? '1 dish sent to the kitchen.' : "{$count} dishes sent to the kitchen.", 'data' => $this->full($tab->refresh())]);
    }

    /** Status change from the kitchen screen or the floor. */
    public function itemStatus(Request $request, string $item): JsonResponse
    {
        $line = DineTabItem::whereIn('tab_id', DineTab::select('id'))->findOrFail($item);
        $data = $request->validate(['status' => 'required|in:sent,preparing,ready,served,void']);

        // Cooking is the kitchen's job; serving and voiding are the floor's.
        $user = $request->user();
        $permissions = app(\App\Services\PermissionService::class);
        $business = app('current_business');
        $needs = in_array($data['status'], ['served', 'void'], true) ? 'tables.edit' : 'kitchen.edit';
        abort_unless($permissions->userCan($user, $needs, $business->id), 403, 'You do not have permission to do that.');

        $line = $this->restaurant->setStatus($line, $data['status'], $user);
        return response()->json(['success' => true, 'data' => $line]);
    }

    public function pay(Request $request, string $id): JsonResponse
    {
        $tab = DineTab::findOrFail($id);
        $data = $request->validate([
            'item_ids'             => 'nullable|array',
            'item_ids.*'           => 'integer',
            'customer_id'          => ['nullable', Rule::exists('customers', 'id')->where('business_id', app('current_business')->id)],
            'discount'             => 'nullable|numeric|min:0',
            'coupon_code'          => 'nullable|string|max:40',
            'loyalty_points'       => 'nullable|numeric|min:0',
            'payments'             => 'array',
            'payments.*.amount'    => 'required|numeric|gt:0',
            'payments.*.method'    => 'required|in:cash,card,bank,mobile,other',
            'payments.*.reference' => 'nullable|string|max:255',
            'tendered'             => 'nullable|numeric|min:0',
            'method'               => 'nullable|required_without:payments|in:cash,card,bank,mobile,other',
            'reference'            => 'nullable|string|max:255',
        ]);
        $order = $this->restaurant->pay($tab, $data);
        $this->audit->record('create', 'pos', $order->id, null, ['number' => $order->number, 'total' => $order->total, 'tab' => $tab->number]);

        $paid = !empty($data['payments']) ? (float) collect($data['payments'])->sum('amount') : (float) $order->total;
        return response()->json([
            'success' => true,
            'message' => $tab->refresh()->status === 'closed' ? 'Paid in full. The table is free.' : 'Payment taken.',
            'data'    => ['order' => $order, 'tab' => $this->full($tab)],
            'change'  => round(max((float) ($data['tendered'] ?? $paid) - (float) $order->total, 0), 2),
        ]);
    }

    public function move(Request $request, string $id): JsonResponse
    {
        $data = $request->validate(['table_id' => ['required', Rule::exists('dining_tables', 'id')->where('business_id', app('current_business')->id)]]);
        $tab = $this->restaurant->move(DineTab::findOrFail($id), (int) $data['table_id']);
        return response()->json(['success' => true, 'message' => "Moved to {$tab->table->name}.", 'data' => $this->full($tab)]);
    }

    public function cancel(string $id): JsonResponse
    {
        $tab = $this->restaurant->cancel(DineTab::findOrFail($id));
        $this->audit->record('delete', 'tables', $tab->id, null, ['number' => $tab->number]);
        return response()->json(['success' => true, 'message' => 'Tab cancelled.', 'data' => $this->full($tab)]);
    }

    /** Tabs closed today, newest first. */
    public function history(Request $request): JsonResponse
    {
        $day = $request->date('date') ?? now();
        $tabs = DineTab::whereIn('status', ['closed', 'cancelled'])
            ->whereBetween('closed_at', [$day->copy()->startOfDay(), $day->copy()->endOfDay()])
            ->with(['table:id,name', 'items.product:id,tax_rate', 'waiter:id,first_name,last_name'])
            ->latest('closed_at')->limit(200)->get();
        return response()->json(['success' => true, 'data' => $tabs->map(fn ($t) => $this->brief($t))->values()]);
    }

    /** What the kitchen has to cook: dishes sent and not yet served, oldest tab first. */
    public function kitchen(): JsonResponse
    {
        $items = DineTabItem::whereIn('status', DineTabItem::KITCHEN)
            // A paid tab keeps only what still needs cooking (prepaid takeaway); its ready plates have left.
            ->where(fn ($q) => $q->whereHas('tab', fn ($t) => $t->where('status', 'open'))
                ->orWhere(fn ($q) => $q->whereIn('status', ['sent', 'preparing'])->whereHas('tab', fn ($t) => $t->where('status', 'closed'))))
            ->with('tab.table')->orderBy('sent_at')->get();

        $tickets = $items->groupBy('tab_id')->map(function ($lines) {
            $tab = $lines->first()->tab;
            return [
                'tab_id'   => $tab->id,
                'number'   => $tab->number,
                'name'     => $tab->displayName(),
                'guests'   => $tab->guests,
                'sent_at'  => $lines->min('sent_at'),
                'items'    => $lines->map(fn ($i) => $i->only(['id', 'name', 'quantity', 'options', 'note', 'status', 'sent_at', 'ready_at']))->values(),
            ];
        })->sortBy('sent_at')->values();

        return response()->json(['success' => true, 'data' => $tickets]);
    }

    private function brief(DineTab $tab): array
    {
        $totals = $this->restaurant->totals($tab);
        return $tab->only(['id', 'number', 'status', 'guests', 'label', 'table_id', 'opened_at', 'closed_at']) + [
            'name'   => $tab->displayName(),
            'waiter' => $tab->waiter?->only(['id', 'first_name', 'last_name']),
            'items'  => $tab->items->where('status', '!=', 'void')->count(),
        ] + $totals;
    }

    private function full(DineTab $tab): array
    {
        $tab->load(['table', 'customer:id,name,phone,loyalty_points', 'waiter:id,first_name,last_name', 'items' => fn ($q) => $q->orderBy('id'), 'items.product:id,tax_rate,options']);
        return $tab->toArray() + ['name' => $tab->displayName(), 'totals' => $this->restaurant->totals($tab)];
    }
}
