<?php

namespace App\Services;

use App\Models\Business;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Stock;
use App\Models\Supplier;
use App\Models\SupplierBill;
use App\Models\SupplierPayment;
use App\Models\Warehouse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Buying: purchase orders, goods receipts (stock in + supplier bill),
 * returns to the supplier, direct bills and supplier payments.
 *
 * Postings: receipt Dr Inventory / Cr Payable; direct bill Dr chosen account /
 * Cr Payable; payment Dr Payable / Cr Cash or Bank; return Dr Payable / Cr Inventory.
 */
class PurchasingService
{
    public function __construct(private InventoryService $inventory, private AccountingService $accounting) {}

    /** $data: supplier_id, warehouse_id?, order_date?, expected_date?, notes?, items: [{product_id, quantity, unit_cost?}] */
    public function createOrder(Business $business, array $data): PurchaseOrder
    {
        return DB::transaction(function () use ($business, $data) {
            $warehouse = isset($data['warehouse_id'])
                ? Warehouse::findOrFail($data['warehouse_id'])
                : $this->inventory->defaultWarehouse($business);

            $sequence = $this->nextSequence($business, PurchaseOrder::class);
            $order = PurchaseOrder::create([
                'tenant_id'     => $business->tenant_id,
                'business_id'   => $business->id,
                'sequence'      => $sequence,
                'number'        => sprintf('PO-%06d', $sequence),
                'supplier_id'   => $data['supplier_id'],
                'warehouse_id'  => $warehouse->id,
                'branch_id'     => $warehouse->branch_id,
                'status'        => 'pending',
                'order_date'    => $data['order_date'] ?? now()->toDateString(),
                'expected_date' => $data['expected_date'] ?? null,
                'notes'         => $data['notes'] ?? null,
                'created_by'    => auth()->id(),
            ]);
            $this->writeItems($order, $data['items']);

            return $order->fresh(['items', 'supplier']);
        });
    }

    public function updateOrder(PurchaseOrder $order, array $data): PurchaseOrder
    {
        return DB::transaction(function () use ($order, $data) {
            $order = $this->lock($order);
            if ($order->status !== 'pending') {
                throw ValidationException::withMessages(['status' => ['Only purchase orders waiting for approval can be edited.']]);
            }
            if (isset($data['warehouse_id'])) {
                $data['branch_id'] = Warehouse::findOrFail($data['warehouse_id'])->branch_id;
            }
            $order->update(collect($data)->only(['supplier_id', 'warehouse_id', 'branch_id', 'order_date', 'expected_date', 'notes'])->all());
            if (isset($data['items'])) {
                $order->items()->delete();
                $this->writeItems($order, $data['items']);
            }

            return $order->fresh(['items', 'supplier']);
        });
    }

    private function writeItems(PurchaseOrder $order, array $items): void
    {
        if (!$items) {
            throw ValidationException::withMessages(['items' => ['Add at least one item.']]);
        }

        $total = 0.0;
        foreach ($items as $i => $line) {
            $product = Product::find($line['product_id']);
            if (!$product || $product->type === 'service' || !$product->track_stock) {
                throw ValidationException::withMessages(["items.{$i}.product_id" => ['Only stocked products can be bought on a purchase order. Use a bill for services.']]);
            }
            $qty  = round((float) $line['quantity'], 3);
            $cost = round(isset($line['unit_cost']) ? (float) $line['unit_cost'] : (float) $product->cost_price, 2);
            $lineTotal = round($qty * $cost, 2);

            $order->items()->create([
                'product_id' => $product->id,
                'name'       => $product->name,
                'sku'        => $product->sku,
                'quantity'   => $qty,
                'unit_cost'  => $cost,
                'line_total' => $lineTotal,
            ]);
            $total += $lineTotal;
        }

        $order->update(['total' => round($total, 2)]);
    }

    public function approve(PurchaseOrder $order): PurchaseOrder
    {
        return $this->decide($order, 'approved');
    }

    public function reject(PurchaseOrder $order): PurchaseOrder
    {
        return $this->decide($order, 'rejected');
    }

    private function decide(PurchaseOrder $order, string $status): PurchaseOrder
    {
        return DB::transaction(function () use ($order, $status) {
            $order = $this->lock($order);
            if ($order->status !== 'pending') {
                throw ValidationException::withMessages(['status' => ['This purchase order has already been decided.']]);
            }
            if ($status === 'approved' && (int) $order->created_by === (int) auth()->id() && !\App\Support\BusinessScope::isOwner(auth()->user())) {
                throw ValidationException::withMessages(['status' => ['A purchase order must be approved by someone other than the person who raised it.']]);
            }
            $order->update(['status' => $status, 'approved_by' => auth()->id(), 'approved_at' => now()]);

            return $order;
        });
    }

    public function cancel(PurchaseOrder $order): PurchaseOrder
    {
        return DB::transaction(function () use ($order) {
            $order = $this->lock($order);
            if (in_array($order->status, ['partial', 'received'], true)) {
                // Close what is left to come; what arrived stays.
                $order->update(['status' => 'received']);
                return $order;
            }
            if (!in_array($order->status, ['pending', 'approved'], true)) {
                throw ValidationException::withMessages(['status' => ['This purchase order cannot be cancelled.']]);
            }
            $order->update(['status' => 'cancelled']);

            return $order;
        });
    }

    /**
     * Goods arrived. $lines: [{item_id, quantity}] (empty = everything still due).
     * Adds stock, moves the product's average cost, and raises a supplier bill.
     */
    public function receive(PurchaseOrder $order, array $lines = [], ?array $bill = null): SupplierBill
    {
        return DB::transaction(function () use ($order, $lines, $bill) {
            // Same lock as finishing a production run: both change average costs.
            Business::whereKey($order->business_id)->lockForUpdate()->first();
            $order = $this->lock($order);
            if (!in_array($order->status, ['approved', 'partial'], true)) {
                throw ValidationException::withMessages(['status' => ['Only approved purchase orders can be received.']]);
            }

            $items = $order->items()->get()->keyBy('id');
            $wanted = $lines
                ? collect($lines)->mapWithKeys(fn ($l) => [(int) $l['item_id'] => round((float) $l['quantity'], 3)])
                : $items->mapWithKeys(fn ($i) => [$i->id => $i->remaining()]);

            $warehouse = Warehouse::findOrFail($order->warehouse_id);
            $value = 0.0;

            foreach ($wanted as $itemId => $qty) {
                if ($qty <= 0) {
                    continue;
                }
                $item = $items->get($itemId);
                if (!$item) {
                    throw ValidationException::withMessages(['lines' => ['A line does not belong to this purchase order.']]);
                }
                if ($qty > $item->remaining() + 0.0001) {
                    throw ValidationException::withMessages(['lines' => ["Only {$item->remaining()} of {$item->name} is still due."]]);
                }

                $product = Product::findOrFail($item->product_id);
                $this->moveAverageCost($product, $qty, (float) $item->unit_cost);
                $this->inventory->move($product, $warehouse, $qty, 'purchase', $order, "Received on {$order->number}", (float) $item->unit_cost);

                $item->update(['received_quantity' => round((float) $item->received_quantity + $qty, 3)]);
                $value += round($qty * (float) $item->unit_cost, 2);
            }

            if ($value <= 0) {
                throw ValidationException::withMessages(['lines' => ['Enter at least one quantity to receive.']]);
            }

            $fresh = $order->items()->get();
            $done = $fresh->every(fn ($i) => $i->remaining() <= 0);
            $order->update([
                'status'         => $done ? 'received' : 'partial',
                'received_total' => round((float) $order->received_total + $value, 2),
            ]);

            $business = Business::findOrFail($order->business_id);
            $supplier = Supplier::findOrFail($order->supplier_id);
            $record = $this->createBill($business, $supplier, [
                'purchase_order_id'  => $order->id,
                'supplier_reference' => $bill['supplier_reference'] ?? null,
                'bill_date'          => $bill['bill_date'] ?? now()->toDateString(),
                'total'              => round($value, 2),
                'description'        => "Goods received on {$order->number}",
            ]);

            $this->accounting->post($business, $record->bill_date->toDateString(), "Goods received {$order->number} ({$supplier->name})", [
                ['account' => $this->accounting->account($business, 'inventory'), 'debit' => $value],
                ['account' => $this->accounting->account($business, 'payable'), 'credit' => $value],
            ], $record, $record->number);

            return $record;
        });
    }

    /** Send received goods back. $lines: [{item_id, quantity}]. Lowers what we owe the supplier. */
    public function returnItems(PurchaseOrder $order, array $lines, ?string $reason = null): PurchaseOrder
    {
        return DB::transaction(function () use ($order, $lines, $reason) {
            $order = $this->lock($order);
            $items = $order->items()->get()->keyBy('id');
            $warehouse = Warehouse::findOrFail($order->warehouse_id);
            $value = 0.0;

            foreach ($lines as $l) {
                $qty = round((float) $l['quantity'], 3);
                $item = $items->get((int) $l['item_id']);
                if (!$item || $qty <= 0) {
                    continue;
                }
                if ($qty > $item->returnable() + 0.0001) {
                    throw ValidationException::withMessages(['lines' => ["Only {$item->returnable()} of {$item->name} can be returned."]]);
                }
                $product = Product::findOrFail($item->product_id);
                $this->inventory->move($product, $warehouse, -$qty, 'purchase', $order, "Returned to supplier ({$order->number})" . ($reason ? ": {$reason}" : ''), (float) $item->unit_cost);
                $item->update(['returned_quantity' => round((float) $item->returned_quantity + $qty, 3)]);
                $value += round($qty * (float) $item->unit_cost, 2);
            }

            if ($value <= 0) {
                throw ValidationException::withMessages(['lines' => ['Enter at least one quantity to return.']]);
            }

            $order->update(['returned_total' => round((float) $order->returned_total + $value, 2)]);

            // Take the value off this order's bills, newest first.
            $left = $value;
            foreach ($order->bills()->orderByDesc('id')->lockForUpdate()->get() as $bill) {
                $room = round((float) $bill->total - (float) $bill->returned_total, 2);
                $take = min($room, $left);
                if ($take <= 0) {
                    continue;
                }
                $bill->returned_total = round((float) $bill->returned_total + $take, 2);
                $bill->refreshStatus();
                $left = round($left - $take, 2);
                if ($left <= 0) {
                    break;
                }
            }

            $business = Business::findOrFail($order->business_id);
            $this->accounting->post($business, now()->toDateString(), "Return to supplier on {$order->number}", [
                ['account' => $this->accounting->account($business, 'payable'), 'debit' => $value],
                ['account' => $this->accounting->account($business, 'inventory'), 'credit' => $value],
            ], $order, $order->number);

            return $order->fresh(['items', 'bills']);
        });
    }

    /** A bill that is not from a purchase order (services, rent, an opening balance). Posts Dr $accountId / Cr Payable. */
    public function directBill(Business $business, Supplier $supplier, array $data): SupplierBill
    {
        return DB::transaction(function () use ($business, $supplier, $data) {
            $bill = $this->createBill($business, $supplier, $data);
            $this->accounting->post($business, $bill->bill_date->toDateString(), "Bill {$bill->number} ({$supplier->name})", [
                ['account' => $data['account_id'], 'debit' => (float) $bill->total, 'description' => $bill->description],
                ['account' => $this->accounting->account($business, 'payable'), 'credit' => (float) $bill->total],
            ], $bill, $bill->supplier_reference ?? $bill->number);

            return $bill;
        });
    }

    private function createBill(Business $business, Supplier $supplier, array $data): SupplierBill
    {
        $sequence = $this->nextSequence($business, SupplierBill::class);
        $billDate = Carbon::parse($data['bill_date'] ?? now()->toDateString());

        return SupplierBill::create([
            'tenant_id'          => $business->tenant_id,
            'business_id'        => $business->id,
            'sequence'           => $sequence,
            'number'             => sprintf('BILL-%06d', $sequence),
            'supplier_id'        => $supplier->id,
            'purchase_order_id'  => $data['purchase_order_id'] ?? null,
            'account_id'         => $data['account_id'] ?? null,
            'supplier_reference' => $data['supplier_reference'] ?? null,
            'bill_date'          => $billDate->toDateString(),
            'due_date'           => $data['due_date'] ?? $billDate->copy()->addDays((int) $supplier->payment_terms_days)->toDateString(),
            'total'              => round((float) $data['total'], 2),
            'status'             => 'unpaid',
            'description'        => $data['description'] ?? null,
            'created_by'         => auth()->id(),
        ]);
    }

    public function pay(SupplierBill $bill, float $amount, string $method, ?string $reference = null, ?string $date = null): SupplierPayment
    {
        return DB::transaction(function () use ($bill, $amount, $method, $reference, $date) {
            $bill = SupplierBill::whereKey($bill->id)->lockForUpdate()->firstOrFail();
            $amount = round($amount, 2);
            if ($amount > $bill->balance_due + 0.004) {
                throw ValidationException::withMessages(['amount' => ['This is more than the ' . number_format(max($bill->balance_due, 0), 2) . ' still owed on the bill.']]);
            }

            $payment = SupplierPayment::create([
                'tenant_id'        => $bill->tenant_id,
                'business_id'      => $bill->business_id,
                'supplier_id'      => $bill->supplier_id,
                'supplier_bill_id' => $bill->id,
                'amount'           => $amount,
                'method'           => $method,
                'reference'        => $reference,
                'paid_at'          => $date ? Carbon::parse($date) : now(),
                'created_by'       => auth()->id(),
            ]);
            $bill->paid_total = round((float) $bill->paid_total + $amount, 2);
            $bill->refreshStatus();

            $business = Business::findOrFail($bill->business_id);
            $this->accounting->post($business, $payment->paid_at->toDateString(), "Payment on {$bill->number}", [
                ['account' => $this->accounting->account($business, 'payable'), 'debit' => $amount],
                ['account' => $this->accounting->account($business, $method === 'cash' ? 'cash' : 'bank'), 'credit' => $amount],
            ], $payment, $reference ?? $bill->number);

            return $payment;
        });
    }

    /** Weighted average: (stock on hand × old cost + received × price) ÷ new stock. */
    private function moveAverageCost(Product $product, float $qty, float $unitCost): void
    {
        $onHand = max((float) Stock::withoutGlobalScopes()->where('product_id', $product->id)->sum('quantity'), 0);
        $cost = $onHand > 0
            ? round(($onHand * (float) $product->cost_price + $qty * $unitCost) / ($onHand + $qty), 2)
            : round($unitCost, 2);
        if (abs($cost - (float) $product->cost_price) >= 0.005) {
            $product->update(['cost_price' => $cost]);
        }
    }

    /** @param class-string<\Illuminate\Database\Eloquent\Model> $model */
    private function nextSequence(Business $business, string $model): int
    {
        Business::whereKey($business->id)->lockForUpdate()->first();
        return (int) $model::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;
    }

    private function lock(PurchaseOrder $order): PurchaseOrder
    {
        return PurchaseOrder::whereKey($order->id)->lockForUpdate()->firstOrFail();
    }
}
