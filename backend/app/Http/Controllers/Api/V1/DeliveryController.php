<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Order;
use App\Services\AuditService;
use App\Services\PermissionService;
use App\Services\WholesaleService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Deliveries: packing, the driver's run, proof of delivery and cash collected at the door. */
class DeliveryController extends CrudController
{
    protected string $model = Delivery::class;
    protected string $module = 'delivery';
    protected array $searchable = ['number', 'contact_name', 'phone', 'address', 'area'];
    protected array $with = ['order:id,number,status,total,paid_total,returned_total,refunded_total,payment_status', 'customer:id,name,phone', 'driver:id,first_name,last_name,phone'];
    protected array $filters = ['status', 'driver_id', 'customer_id', 'area'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private WholesaleService $wholesale, private PermissionService $permissions)
    {
        parent::__construct($audit);
    }

    /** People who only deliver see their own runs. */
    protected function query(Request $request): Builder
    {
        $q = parent::query($request)
            ->when($request->query('date'), fn ($q, $v) => $q->where('scheduled_for', $v))
            ->when($request->boolean('open'), fn ($q) => $q->whereIn('status', ['pending', 'packed', 'dispatched', 'failed']));
        if ($request->boolean('mine') || !$this->canManage($request)) {
            $q->where('driver_id', $request->user()->id);
        }
        return $q;
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $business = app('current_business');
        return [
            'order_id'      => ['nullable', Rule::exists('orders', 'id')->where('business_id', $business->id)],
            'customer_id'   => ['nullable', Rule::exists('customers', 'id')->where('business_id', $business->id)],
            'contact_name'  => 'nullable|string|max:120',
            'phone'         => 'nullable|string|max:40',
            'address'       => [$record ? 'sometimes' : 'nullable', 'string', 'max:500'],
            'area'          => 'nullable|string|max:80',
            'driver_id'     => ['nullable', BusinessScope::member()],
            'vehicle'       => 'nullable|string|max:40',
            'scheduled_for' => 'nullable|date',
            'cod_amount'    => 'nullable|numeric|min:0|max:99999999',
            'notes'         => 'nullable|string|max:2000',
            'branch_id'     => ['nullable', $this->inBusiness('branches')],
        ];
    }

    public function index(Request $request): JsonResponse
    {
        $response = parent::index($request);
        $payload = $response->getData(true);

        $base = Delivery::query();
        if (!$this->canManage($request)) {
            $base->where('driver_id', $request->user()->id);
        }
        // "Today" is the business's own day, not the server's UTC day.
        $local = now(app('current_business')->timezone ?: config('app.timezone'));
        $today = $local->toDateString();
        $dayStart = $local->copy()->startOfDay()->utc();
        $payload['summary'] = [
            'to_pack'       => (clone $base)->where('status', 'pending')->count(),
            'on_the_road'   => (clone $base)->where('status', 'dispatched')->count(),
            'delivered_today' => (clone $base)->where('status', 'delivered')->where('delivered_at', '>=', $dayStart)->count(),
            'failed'        => (clone $base)->where('status', 'failed')->count(),
            'cash_to_collect' => round((clone $base)->where('status', 'dispatched')->where('cod_amount', '>', 0)->with('order')->get()
                ->sum(fn (Delivery $d) => min((float) $d->cod_amount, (float) ($d->order?->balance_due ?? 0))), 2),
            'cash_today'    => round((float) (clone $base)->where('status', 'delivered')->where('delivered_at', '>=', $dayStart)->sum('collected_amount'), 2),
            'today'         => $today,
        ];
        return response()->json($payload);
    }

    /** Finished orders that still need a delivery. Whoever plans deliveries can look these up without access to all of sales. */
    public function orders(Request $request): JsonResponse
    {
        $orders = Order::query()->with('customer:id,name,phone,address')
            ->where('status', 'completed')
            ->whereNotIn('id', Delivery::query()->select('order_id')->whereNotNull('order_id')->whereNotIn('status', ['failed', 'cancelled']))
            ->when($request->query('search'), fn ($q, $v) => $q->where(fn ($q) => $q
                ->whereRaw('LOWER(number) LIKE ?', ['%' . strtolower($v) . '%'])
                ->orWhereHas('customer', fn ($c) => $c->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($v) . '%']))))
            ->orderByDesc('id')->limit(20)->get();
        return response()->json(['success' => true, 'data' => $orders->map(fn (Order $o) => [
            'id' => $o->id, 'number' => $o->number, 'total' => $o->total, 'balance_due' => $o->balance_due,
            'customer' => $o->customer?->only(['id', 'name', 'phone', 'address']),
        ])]);
    }

    /** Names and addresses only, for a delivery without an order. */
    public function customers(Request $request): JsonResponse
    {
        $customers = Customer::query()->select('id', 'name', 'phone', 'address')
            ->when($request->query('search'), fn ($q, $v) => $q->where(fn ($q) => $q
                ->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($v) . '%'])->orWhere('phone', 'like', "%{$v}%")))
            ->orderBy('name')->limit(20)->get();
        return response()->json(['success' => true, 'data' => $customers->map->only(['id', 'name', 'phone', 'address'])]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules($request));
        $delivery = $this->wholesale->createDelivery(app('current_business'), $data);
        $this->audit->record('create', $this->module, $delivery->id, null, $data);
        return response()->json(['success' => true, 'message' => "Delivery {$delivery->number} created.", 'data' => $this->present($delivery->fresh($this->with))], 201);
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if ($record && in_array($record->status, ['delivered', 'cancelled'], true) && array_diff(array_keys($data), ['notes'])) {
            throw \Illuminate\Validation\ValidationException::withMessages(['status' => ['This delivery is closed. Only the notes can change.']]);
        }
        if ($record && !$record->order_id && (float) ($data['cod_amount'] ?? 0) > 0) {
            throw \Illuminate\Validation\ValidationException::withMessages(['cod_amount' => ['Cash can only be collected against an order.']]);
        }
        if ($record?->order && isset($data['cod_amount'])) {
            $this->wholesale->checkCash($record->order, (float) $data['cod_amount']);
        }
        unset($data['order_id']);
        return $data;
    }

    /** Drivers close their runs through status(); the address, driver and cash to collect are the dispatcher's. */
    public function update(Request $request, string $id): JsonResponse
    {
        if (!$this->canManage($request)) {
            return response()->json(['success' => false, 'message' => 'Only the dispatcher can do that.'], 403);
        }
        return parent::update($request, $id);
    }

    /** Move it along: packed, dispatched, delivered, failed, cancelled or back to pending. */
    public function status(Request $request, string $id): JsonResponse
    {
        /** @var Delivery $delivery */
        $delivery = $this->find($request, $id);
        $data = $request->validate([
            'status'           => ['required', Rule::in(['pending', 'packed', 'dispatched', 'delivered', 'failed', 'cancelled'])],
            'driver_id'        => ['nullable', BusinessScope::member()],
            'vehicle'          => 'nullable|string|max:40',
            'collected_amount' => 'nullable|numeric|min:0|max:99999999',
            'method'           => 'nullable|in:cash,card,bank,mobile,other',
            'received_by'      => 'nullable|string|max:120',
            'failure_reason'   => 'nullable|string|max:255',
            'scheduled_for'    => 'nullable|date',
            'notes'            => 'nullable|string|max:500',
        ]);

        // A driver can only mark their own run delivered or failed.
        if (!$this->canManage($request) && !in_array($data['status'], ['delivered', 'failed'], true)) {
            return response()->json(['success' => false, 'message' => 'Only the dispatcher can do that.'], 403);
        }

        $delivery = $this->wholesale->advance(app('current_business'), $delivery, $data['status'], $data);
        $this->audit->record('status', $this->module, $delivery->id, null, $data);
        $messages = [
            'packed' => 'Packed and ready to go.', 'dispatched' => 'Out for delivery.', 'delivered' => 'Delivered.',
            'failed' => 'Marked as not delivered.', 'cancelled' => 'Delivery cancelled.', 'pending' => 'Back in the queue.',
        ];
        return response()->json(['success' => true, 'message' => $messages[$data['status']], 'data' => $this->present($delivery)]);
    }

    protected function beforeDelete(Model $record): ?string
    {
        return in_array($record->status, ['pending', 'cancelled'], true) ? null : 'Only a delivery that has not left can be deleted. Cancel it instead.';
    }

    private function canManage(Request $request): bool
    {
        return $this->permissions->userCan($request->user(), 'delivery.manage', app('current_business')->id);
    }
}
