<?php

namespace App\Services;

use App\Models\Business;
use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Order;
use App\Models\PriceList;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Wholesale: price lists per customer group (set prices, quantity breaks and a
 * discount on the rest), and deliveries from packing to the customer's door.
 */
class WholesaleService
{
    public function __construct(private SalesService $sales, private NotifyService $notify) {}

    /** Save a price list with its items. $items: [{product_id, min_quantity?, price}] */
    public function savePriceList(array $data, ?PriceList $list = null): PriceList
    {
        $items = $data['items'] ?? null;
        unset($data['items']);

        return DB::transaction(function () use ($data, $items, $list) {
            $list = $list ? tap($list)->update($data) : PriceList::create($data);
            if (is_array($items)) {
                $seen = [];
                foreach ($items as $i => $item) {
                    $key = $item['product_id'] . '@' . round((float) ($item['min_quantity'] ?? 1), 3);
                    if (isset($seen[$key])) {
                        throw ValidationException::withMessages(["items.{$i}.min_quantity" => ['This product already has a price from that quantity.']]);
                    }
                    $seen[$key] = true;
                }
                $list->items()->delete();
                foreach ($items as $item) {
                    $list->items()->create([
                        'product_id'   => $item['product_id'],
                        'min_quantity' => round(max((float) ($item['min_quantity'] ?? 1), 0.001), 3),
                        'price'        => round((float) $item['price'], 2),
                    ]);
                }
            }
            return $list->load('items.product');
        });
    }

    /** The active price list for a customer's group, if any. */
    public function listFor(?Customer $customer): ?PriceList
    {
        if (!$customer?->customer_group) {
            return null;
        }
        return PriceList::with('items')->where('active', true)
            ->whereRaw('LOWER(customer_group) = ?', [mb_strtolower($customer->customer_group)])
            ->orderBy('id')->first();
    }

    /**
     * The unit price a customer pays for a quantity of a product, with where it
     * came from. Falls back to the product's normal price.
     */
    public function priceFor(Product $product, ?Customer $customer, float $quantity, ?PriceList $list = null): array
    {
        $normal = (float) $product->sell_price;
        $list ??= $this->listFor($customer);
        if (!$list) {
            return ['price' => $normal, 'normal' => $normal, 'source' => 'normal', 'list' => null];
        }

        $tier = $list->items
            ->where('product_id', $product->id)
            ->filter(fn ($i) => (float) $i->min_quantity <= $quantity + 0.0005)
            ->sortByDesc(fn ($i) => (float) $i->min_quantity)
            ->first();
        if ($tier) {
            return ['price' => (float) $tier->price, 'normal' => $normal, 'source' => 'list', 'list' => $list->name, 'min_quantity' => (float) $tier->min_quantity];
        }
        if ((float) $list->discount_percent > 0) {
            return ['price' => round($normal * (1 - (float) $list->discount_percent / 100), 2), 'normal' => $normal, 'source' => 'discount', 'list' => $list->name];
        }
        return ['price' => $normal, 'normal' => $normal, 'source' => 'normal', 'list' => $list->name];
    }

    /** Fill in list prices for order lines that do not carry their own price. */
    public function applyPrices(?int $customerId, array $items): array
    {
        $customer = $customerId ? Customer::find($customerId) : null;
        $list = $this->listFor($customer);
        if (!$list) {
            return $items;
        }
        foreach ($items as $i => $line) {
            if (isset($line['unit_price']) && $line['unit_price'] !== null && $line['unit_price'] !== '') {
                continue;
            }
            $product = Product::find($line['product_id'] ?? 0);
            if ($product) {
                $items[$i]['unit_price'] = $this->priceFor($product, $customer, (float) ($line['quantity'] ?? 1), $list)['price'];
            }
        }
        return $items;
    }

    // ── Deliveries ──────────────────────────────────────────────────────

    public function createDelivery(Business $business, array $data): Delivery
    {
        return DB::transaction(function () use ($business, $data) {
            // Numbering and the one-active-delivery-per-order rule both need this lock.
            Business::whereKey($business->id)->lockForUpdate()->first();
            $order = !empty($data['order_id']) ? Order::with('customer')->findOrFail($data['order_id']) : null;
            if ($order && Delivery::where('order_id', $order->id)->whereNotIn('status', ['failed', 'cancelled'])->exists()) {
                throw ValidationException::withMessages(['order_id' => ["Order {$order->number} already has a delivery."]]);
            }
            if (!$order && (float) ($data['cod_amount'] ?? 0) > 0) {
                throw ValidationException::withMessages(['cod_amount' => ['Cash can only be collected against an order. Choose the order first.']]);
            }
            if ($order && isset($data['cod_amount'])) {
                $this->checkCash($order, (float) $data['cod_amount']);
            }
            $customer = $order?->customer ?? (!empty($data['customer_id']) ? Customer::find($data['customer_id']) : null);
            $address = $data['address'] ?? $customer?->address;
            if (!$address) {
                throw ValidationException::withMessages(['address' => ['Enter the delivery address.']]);
            }

            $sequence = (int) Delivery::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;

            $delivery = Delivery::create([
                'branch_id'     => $data['branch_id'] ?? $order?->branch_id,
                'sequence'      => $sequence,
                'number'        => sprintf('DL-%05d', $sequence),
                'order_id'      => $order?->id,
                'customer_id'   => $customer?->id,
                'contact_name'  => $data['contact_name'] ?? $customer?->name,
                'phone'         => $data['phone'] ?? $customer?->phone,
                'address'       => $address,
                'area'          => $data['area'] ?? null,
                'driver_id'     => $data['driver_id'] ?? null,
                'vehicle'       => $data['vehicle'] ?? null,
                'status'        => 'pending',
                'scheduled_for' => $data['scheduled_for'] ?? now($business->timezone ?: config('app.timezone'))->toDateString(),
                'cod_amount'    => array_key_exists('cod_amount', $data) && $data['cod_amount'] !== null
                    ? round((float) $data['cod_amount'], 2)
                    : ($order ? (float) $order->balance_due : 0),
                'notes'         => $data['notes'] ?? null,
                'created_by'    => auth()->id(),
            ]);
            if ($delivery->driver_id) {
                $this->tellDriver($business, $delivery);
            }
            return $delivery;
        });
    }

    /** A driver must not be sent to collect more than the order still owes after returns and payments. */
    public function checkCash(Order $order, float $amount): void
    {
        if (round($amount, 2) > $order->balance_due) {
            throw ValidationException::withMessages(['cod_amount' => ["Order {$order->number} has only " . number_format($order->balance_due, 2) . ' left to pay.']]);
        }
    }

    /** Move a delivery along: packed → dispatched → delivered, or failed / cancelled. */
    public function advance(Business $business, Delivery $delivery, string $to, array $data = []): Delivery
    {
        return DB::transaction(function () use ($business, $delivery, $to, $data) {
            Business::whereKey($business->id)->lockForUpdate()->first();
            $delivery = Delivery::with('order')->lockForUpdate()->findOrFail($delivery->id);
            $allowed = [
                'pending'    => ['packed', 'dispatched', 'cancelled'],
                'packed'     => ['dispatched', 'pending', 'cancelled'],
                'dispatched' => ['delivered', 'failed'],
                'failed'     => ['pending', 'cancelled'],
            ];
            if (!in_array($to, $allowed[$delivery->status] ?? [], true)) {
                throw ValidationException::withMessages(['status' => ["A {$delivery->status} delivery cannot be marked {$to}."]]);
            }

            $changes = ['status' => $to];
            switch ($to) {
                case 'packed':
                    $changes['packed_at'] = now();
                    break;
                case 'dispatched':
                    $driver = $data['driver_id'] ?? $delivery->driver_id;
                    if (!$driver) {
                        throw ValidationException::withMessages(['driver_id' => ['Choose who takes it.']]);
                    }
                    $changes += ['driver_id' => $driver, 'vehicle' => $data['vehicle'] ?? $delivery->vehicle, 'dispatched_at' => now(), 'failure_reason' => null];
                    $changes['packed_at'] = $delivery->packed_at ?? now();
                    break;
                case 'delivered':
                    $collected = round((float) ($data['collected_amount'] ?? 0), 2);
                    if ($collected > 0) {
                        if (!$delivery->order) {
                            throw ValidationException::withMessages(['collected_amount' => ['This delivery has no order to put the cash against.']]);
                        }
                        $this->sales->addPayment($delivery->order, $collected, $data['method'] ?? 'cash', $delivery->number);
                    }
                    $changes += [
                        'delivered_at'     => now(),
                        'collected_amount' => $collected,
                        'received_by'      => $data['received_by'] ?? null,
                    ];
                    break;
                case 'failed':
                    if (empty($data['failure_reason'])) {
                        throw ValidationException::withMessages(['failure_reason' => ['Say why it could not be delivered.']]);
                    }
                    $changes['failure_reason'] = $data['failure_reason'];
                    break;
                case 'pending':
                    if ($delivery->status === 'failed' && $delivery->order_id
                        && Delivery::where('order_id', $delivery->order_id)->whereKeyNot($delivery->id)->whereNotIn('status', ['failed', 'cancelled'])->exists()) {
                        throw ValidationException::withMessages(['status' => ["Order {$delivery->order->number} already has another delivery. Cancel this one."]]);
                    }
                    $changes += ['packed_at' => null, 'dispatched_at' => null];
                    if (!empty($data['scheduled_for'])) {
                        $changes['scheduled_for'] = $data['scheduled_for'];
                    }
                    break;
            }
            if (!empty($data['notes'])) {
                $changes['notes'] = trim(($delivery->notes ? $delivery->notes . "\n" : '') . $data['notes']);
            }

            $wasDriver = $delivery->driver_id;
            $delivery->update($changes);
            if ($to === 'dispatched' && $delivery->driver_id !== $wasDriver) {
                $this->tellDriver($business, $delivery);
            }
            if ($to === 'failed') {
                $this->notify->permission($business, 'delivery.manage', "Delivery {$delivery->number} failed",
                    $delivery->failure_reason, "/app/deliveries?open={$delivery->id}", auth()->id(), 'warning');
            }

            return $delivery->fresh(['order', 'customer', 'driver']);
        });
    }

    private function tellDriver(Business $business, Delivery $delivery): void
    {
        if ($delivery->driver_id && $delivery->driver_id !== auth()->id()) {
            $this->notify->user(User::find($delivery->driver_id), $business, "Delivery {$delivery->number}",
                trim(($delivery->contact_name ? "{$delivery->contact_name}, " : '') . $delivery->address), "/app/deliveries?open={$delivery->id}");
        }
    }
}
