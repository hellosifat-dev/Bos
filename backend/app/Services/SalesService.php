<?php

namespace App\Services;

use App\Models\Business;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Product;
use App\Models\Warehouse;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SalesService
{
    public function __construct(private InventoryService $inventory, private AccountingService $accounting) {}

    /**
     * Create an order. $data: customer_id?, warehouse_id?, branch_id?, channel, notes?, discount? (order level),
     * items: [{product_id, quantity, unit_price?, discount?}], complete: bool, payments: [{amount, method, reference?}]
     */
    public function create(Business $business, array $data): Order
    {
        return DB::transaction(function () use ($business, $data) {
            $warehouse = isset($data['warehouse_id'])
                ? Warehouse::findOrFail($data['warehouse_id'])
                : $this->inventory->defaultWarehouse($business);

            // Serialize numbering per business.
            Business::whereKey($business->id)->lockForUpdate()->first();
            $sequence = (int) Order::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;
            $prefix   = $data['channel'] === 'pos' ? 'POS' : 'SO';

            $order = Order::create([
                'tenant_id'    => $business->tenant_id,
                'business_id'  => $business->id,
                'sequence'     => $sequence,
                'number'       => sprintf('%s-%06d', $prefix, $sequence),
                'customer_id'  => $data['customer_id'] ?? null,
                'branch_id'    => $data['branch_id'] ?? $warehouse->branch_id,
                'warehouse_id' => $warehouse->id,
                'channel'      => $data['channel'],
                'status'       => 'draft',
                'notes'        => $data['notes'] ?? null,
                'due_date'     => $data['due_date'] ?? null,
                'created_by'   => auth()->id(),
            ]);

            // The customer's list prices come first, so coupons and points are measured against what is really charged.
            $data['items'] = app(WholesaleService::class)->applyPrices($order->customer_id, $data['items']);

            // Coupon and loyalty points become part of the order-level discount.
            $manual = (float) ($data['discount'] ?? 0);
            $extra  = ['coupon_discount' => 0, 'loyalty_discount' => 0];
            if (!empty($data['coupon_code']) || (float) ($data['loyalty_points'] ?? 0) > 0) {
                $net   = max($this->previewNet($data['items']) - $manual, 0);
                $extra = app(MarketingService::class)->reserve($business, $data, $net);
                $order->update($extra);
                app(MarketingService::class)->attach($order);
            }

            $this->writeItems($order, $data['items'], $manual + (float) $extra['coupon_discount'] + (float) $extra['loyalty_discount']);

            if (!empty($data['complete'])) {
                $paying = (float) collect($data['payments'] ?? [])->sum('amount');
                $this->checkCredit($order->refresh(), $paying);
                $this->complete($order);
            }

            foreach ($data['payments'] ?? [] as $p) {
                if ((float) $p['amount'] > 0) {
                    $this->addPayment($order, (float) $p['amount'], $p['method'] ?? 'cash', $p['reference'] ?? null);
                }
            }

            return $order->fresh(['items', 'payments', 'customer']);
        });
    }

    public function defaultWarehouseId(Business $business): int
    {
        return $this->inventory->defaultWarehouse($business)->id;
    }

    /** Replace a draft's lines. */
    public function updateDraft(Order $order, array $data): Order
    {
        if ($order->status !== 'draft') {
            throw ValidationException::withMessages(['status' => ['Only draft orders can be edited.']]);
        }

        return DB::transaction(function () use ($order, $data) {
            $order->update(array_intersect_key($data, array_flip(['customer_id', 'notes', 'warehouse_id'])));
            if (isset($data['items'])) {
                $order->items()->delete();
                $this->writeItems($order, $data['items'], (float) ($data['discount'] ?? 0));
            }
            return $order->fresh(['items', 'payments', 'customer']);
        });
    }

    /** Order value after line discounts, before tax: what a coupon is measured against. */
    private function previewNet(array $items): float
    {
        $net = 0.0;
        foreach ($items as $line) {
            $product = Product::find($line['product_id'] ?? null);
            $price   = isset($line['unit_price']) ? (float) $line['unit_price'] : (float) ($product?->sell_price ?? 0);
            $gross   = round((float) ($line['quantity'] ?? 0) * $price, 2);
            $net    += max($gross - (float) ($line['discount'] ?? 0), 0);
        }
        return round($net, 2);
    }

    /**
     * A customer with a credit limit cannot owe more than it once this sale is
     * done. $paying is what is paid at the counter right now.
     */
    public function checkCredit(Order $order, float $paying = 0): void
    {
        $customer = $order->customer;
        if (!$customer || $customer->credit_limit === null) {
            return;
        }
        $owed = $customer->outstanding() + max((float) $order->total - $paying, 0);
        if ($owed > (float) $customer->credit_limit + 0.004) {
            throw ValidationException::withMessages(['customer_id' => [sprintf(
                '%s would owe %s, over their credit limit of %s. Take a payment now or raise the limit.',
                $customer->name, number_format($owed, 2), number_format((float) $customer->credit_limit, 2)
            )]]);
        }
    }

    private function writeItems(Order $order, array $items, float $orderDiscount): void
    {
        if (!$items) {
            throw ValidationException::withMessages(['items' => ['Add at least one item.']]);
        }

        // Lines without their own price get the customer's price list (wholesale).
        $items = app(WholesaleService::class)->applyPrices($order->customer_id, $items);

        // First pass: price each line before tax.
        $prepared = [];
        foreach ($items as $i => $line) {
            $product = Product::find($line['product_id']);
            if (!$product || $product->status !== 'active') {
                throw ValidationException::withMessages(["items.{$i}.product_id" => ['Product is not available.']]);
            }

            $qty      = (float) $line['quantity'];
            $price    = isset($line['unit_price']) ? (float) $line['unit_price'] : (float) $product->sell_price;
            $gross    = round($qty * $price, 2);
            $discount = min(round((float) ($line['discount'] ?? 0), 2), $gross);
            $prepared[] = compact('product', 'qty', 'price', 'gross', 'discount') + ['net' => round($gross - $discount, 2)];
        }

        // An order-level discount lowers the taxable amount, so it is spread
        // over the lines (by their net value) before tax is worked out.
        $netSum        = array_sum(array_column($prepared, 'net'));
        $orderDiscount = round(min(max($orderDiscount, 0), $netSum), 2);
        $remaining     = $orderDiscount;
        $last          = count($prepared) - 1;

        $subtotal = $discounts = $tax = $total = 0.0;

        foreach ($prepared as $idx => $p) {
            $share = $idx === $last
                ? $remaining
                : ($netSum > 0 ? round($orderDiscount * $p['net'] / $netSum, 2) : 0.0);
            $share      = min($share, $p['net']);
            $remaining  = round($remaining - $share, 2);
            $taxable    = round($p['net'] - $share, 2);
            $lineTax    = round($taxable * (float) $p['product']->tax_rate / 100, 2);

            $order->items()->create([
                'product_id' => $p['product']->id,
                'name'       => $p['product']->name,
                'sku'        => $p['product']->sku,
                'quantity'   => $p['qty'],
                'unit_price' => $p['price'],
                'unit_cost'  => (float) $p['product']->cost_price,
                'discount'   => round($p['discount'] + $share, 2),
                'tax_rate'   => (float) $p['product']->tax_rate,
                'tax_amount' => $lineTax,
                'line_total' => round($taxable + $lineTax, 2),
            ]);

            $subtotal  += $p['gross'];
            $discounts += $p['discount'] + $share;
            $tax       += $lineTax;
            $total     += $taxable + $lineTax;
        }

        $order->update([
            'subtotal'       => round($subtotal, 2),
            'discount_total' => round($discounts, 2),
            'tax_total'      => round($tax, 2),
            'total'          => round($total, 2),
        ]);
    }

    /** Finalise a draft: deduct stock. */
    public function complete(Order $order): Order
    {
        return DB::transaction(function () use ($order) {
            // Lock and re-check: two simultaneous completes must not deduct stock twice.
            $order = $this->lock($order);
            if ($order->status !== 'draft') {
                throw ValidationException::withMessages(['status' => ['Only draft orders can be completed.']]);
            }

            $warehouse = $order->warehouse ?? $this->inventory->defaultWarehouse($order->business);

            foreach ($order->items()->with('product')->get() as $item) {
                if ($item->product && $item->product->track_stock) {
                    $this->inventory->move($item->product, $warehouse, -(float) $item->quantity, 'sale', $order, $order->number, (float) $item->unit_cost);
                }
            }

            // Credit customers get a due date from their payment terms.
            $due = $order->due_date;
            if (!$due && $order->customer && (int) $order->customer->payment_terms_days > 0) {
                $due = now()->addDays((int) $order->customer->payment_terms_days)->toDateString();
            }
            $order->update(['status' => 'completed', 'completed_at' => now(), 'due_date' => $due]);
            $this->accounting->recordSale($order);
            $this->refreshPaymentStatus($order);
            app(MarketingService::class)->afterComplete($order->refresh());

            return $order;
        });
    }

    /**
     * Cancel a draft. Any deposit taken on it is refunded the same way it was
     * paid, so the ledger and the customer are both square.
     */
    public function cancel(Order $order): Order
    {
        return DB::transaction(function () use ($order) {
            $order = $this->lock($order);
            if ($order->status !== 'draft') {
                throw ValidationException::withMessages(['status' => ['Completed orders must be returned instead of cancelled.']]);
            }

            foreach ($order->payments()->where('type', 'payment')->get() as $paid) {
                $refund = $order->payments()->create([
                    'tenant_id'   => $order->tenant_id,
                    'business_id' => $order->business_id,
                    'type'        => 'refund',
                    'amount'      => $paid->amount,
                    'method'      => $paid->method,
                    'reference'   => "Cancelled {$order->number}",
                    'paid_at'     => now(),
                    'received_by' => auth()->id(),
                ]);
                $order->increment('refunded_total', (float) $paid->amount);
                $this->accounting->recordPayment($refund);
            }

            $order->update(['status' => 'cancelled']);
            app(MarketingService::class)->release($order);
            if ((float) $order->refunded_total > 0) {
                $order->update(['payment_status' => 'refunded']);
            }

            return $order->fresh(['items', 'payments', 'customer']);
        });
    }

    public function addPayment(Order $order, float $amount, string $method, ?string $reference = null): Payment
    {
        return DB::transaction(function () use ($order, $amount, $method, $reference) {
            // The balance is read under a row lock, so two payments cannot both
            // pass the check and overpay the order.
            $order = $this->lock($order);
            if (in_array($order->status, ['cancelled', 'returned'], true)) {
                throw ValidationException::withMessages(['amount' => ['This order no longer accepts payments.']]);
            }

            $due = $order->balance_due;
            if ($amount <= 0 || round($amount, 2) > $due) {
                throw ValidationException::withMessages(['amount' => ["Amount must be between 0.01 and the balance due ({$due})."]]);
            }

            $payment = $order->payments()->create([
                'tenant_id'   => $order->tenant_id,
                'business_id' => $order->business_id,
                'type'        => 'payment',
                'amount'      => round($amount, 2),
                'method'      => $method,
                'reference'   => $reference,
                'paid_at'     => now(),
                'received_by' => auth()->id(),
            ]);
            $order->increment('paid_total', round($amount, 2));
            $this->accounting->recordPayment($payment);
            $this->refreshPaymentStatus($order->refresh());

            return $payment;
        });
    }

    /**
     * Return items from a completed order (all when $lines is empty): restock and refund.
     * $lines: [{item_id, quantity}]
     */
    public function returnItems(Order $order, array $lines, string $method = 'cash'): Order
    {
        return DB::transaction(function () use ($order, $lines, $method) {
            $order = $this->lock($order);
            if ($order->status !== 'completed') {
                throw ValidationException::withMessages(['status' => ['Only completed orders can be returned.']]);
            }

            $items = $order->items()->with('product')->get()->keyBy('id');
            if (!$lines) {
                $lines = $items->map(fn ($i) => ['item_id' => $i->id, 'quantity' => (float) $i->quantity - (float) $i->returned_quantity])
                    ->filter(fn ($l) => $l['quantity'] > 0)->values()->all();
            }

            $warehouse = $order->warehouse ?? $this->inventory->defaultWarehouse($order->business);
            $value = 0.0;
            $returnedQty = [];

            foreach ($lines as $idx => $line) {
                $item = $items->get($line['item_id']);
                $qty  = (float) $line['quantity'];
                $left = $item ? (float) $item->quantity - (float) $item->returned_quantity : 0;
                if (!$item || $qty <= 0 || $qty > $left + 0.0005) {
                    throw ValidationException::withMessages(["lines.{$idx}.quantity" => ['Invalid return quantity.']]);
                }

                if ($item->product && $item->product->track_stock) {
                    $this->inventory->move($item->product, $warehouse, $qty, 'sale_return', $order, "Return {$order->number}", (float) $item->unit_cost);
                }
                $item->increment('returned_quantity', $qty);
                $returnedQty[$item->id] = ($returnedQty[$item->id] ?? 0) + $qty;
                $value += (float) $item->line_total * $qty / (float) $item->quantity;
            }

            // Spread any order-level discount proportionally.
            $linesTotal = (float) $order->items()->sum('line_total');
            if ($linesTotal > 0) {
                $value *= (float) $order->total / $linesTotal;
            }

            $value = round($value, 2);
            $order->increment('returned_total', $value);
            $this->accounting->recordReturn($order, $value, $returnedQty);
            app(MarketingService::class)->afterReturn($order, $value);
            $order->refresh();

            // Refund whatever was paid beyond the reduced order value.
            $refund = round(max($order->netPaid() - $order->netTotal(), 0), 2);
            if ($refund > 0) {
                $refundPayment = $order->payments()->create([
                    'tenant_id'   => $order->tenant_id,
                    'business_id' => $order->business_id,
                    'type'        => 'refund',
                    'amount'      => $refund,
                    'method'      => $method,
                    'reference'   => "Return {$order->number}",
                    'paid_at'     => now(),
                    'received_by' => auth()->id(),
                ]);
                $order->increment('refunded_total', $refund);
                $this->accounting->recordPayment($refundPayment);
            }

            $fullyReturned = $order->items()->get()->every(fn ($i) => (float) $i->returned_quantity >= (float) $i->quantity);
            if ($fullyReturned) {
                $order->update(['status' => 'returned']);
            }
            $this->refreshPaymentStatus($order->refresh());

            return $order->fresh(['items', 'payments', 'customer']);
        });
    }

    private function lock(Order $order): Order
    {
        return Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
    }

    private function refreshPaymentStatus(Order $order): void
    {
        $refunded = (float) $order->refunded_total;
        $net      = $order->netPaid();

        $status = match (true) {
            $refunded > 0 && $net <= 0.004              => 'refunded',
            $net + 0.004 >= $order->netTotal() && $net > 0.004 => 'paid',
            $net <= 0.004                               => 'unpaid',
            default                                     => 'partial',
        };

        $order->update(['payment_status' => $status]);
    }
}
