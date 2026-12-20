<?php

namespace App\Services;

use App\Models\Business;
use App\Models\DineTab;
use App\Models\DineTabItem;
use App\Models\DiningTable;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Tables and tabs: a waiter opens a tab, adds dishes, sends them to the
 * kitchen, and the bill (whole or split by dishes) goes through the till.
 */
class RestaurantService
{
    public function __construct(private SalesService $sales, private NotifyService $notify) {}

    public function open(Business $business, array $data): DineTab
    {
        return DB::transaction(function () use ($business, $data) {
            Business::whereKey($business->id)->lockForUpdate()->first();
            $table = null;
            if (!empty($data['table_id'])) {
                $table = DiningTable::lockForUpdate()->findOrFail($data['table_id']);
                if (!$table->active) {
                    throw ValidationException::withMessages(['table_id' => ["{$table->name} is not in use."]]);
                }
                if (DineTab::where('table_id', $table->id)->where('status', 'open')->exists()) {
                    throw ValidationException::withMessages(['table_id' => ["{$table->name} already has an open tab."]]);
                }
            }
            $sequence = (int) DineTab::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;

            return DineTab::create([
                'branch_id'   => $table?->branch_id,
                'table_id'    => $table?->id,
                'sequence'    => $sequence,
                'number'      => sprintf('TAB-%05d', $sequence),
                'status'      => 'open',
                'guests'      => (int) ($data['guests'] ?? 1),
                'label'       => $data['label'] ?? null,
                'customer_id' => $data['customer_id'] ?? null,
                'waiter_id'   => $data['waiter_id'] ?? auth()->id(),
                'notes'       => $data['notes'] ?? null,
                'opened_at'   => now(),
            ]);
        });
    }

    /** Add dishes. $items: [{product_id, quantity, options?: [names], note?}] */
    public function addItems(DineTab $tab, array $items): void
    {
        $this->mustBeOpen($tab);
        DB::transaction(function () use ($tab, $items) {
            foreach ($items as $i => $line) {
                $product = Product::find($line['product_id']);
                if (!$product || $product->status !== 'active') {
                    throw ValidationException::withMessages(["items.{$i}.product_id" => ['This dish is not on the menu.']]);
                }
                $offered = collect($product->options ?? [])->keyBy('name');
                $chosen = [];
                foreach ($line['options'] ?? [] as $name) {
                    if (!$offered->has($name)) {
                        throw ValidationException::withMessages(["items.{$i}.options" => ["{$product->name} has no add-on \"{$name}\"."]]);
                    }
                    $chosen[] = ['name' => $name, 'price' => round((float) ($offered[$name]['price'] ?? 0), 2)];
                }
                $tab->items()->create([
                    'product_id' => $product->id,
                    'name'       => $product->name,
                    'quantity'   => $line['quantity'],
                    'unit_price' => round((float) $product->sell_price + array_sum(array_column($chosen, 'price')), 2),
                    'options'    => $chosen ?: null,
                    'note'       => $line['note'] ?? null,
                    'status'     => 'new',
                ]);
            }
        });
    }

    /** Send everything not yet sent to the kitchen. */
    public function send(DineTab $tab): int
    {
        $this->mustBeOpen($tab);
        $count = $tab->items()->where('status', 'new')->update(['status' => 'sent', 'sent_at' => now()]);
        if ($count === 0) {
            throw ValidationException::withMessages(['items' => ['Nothing new to send to the kitchen.']]);
        }
        return $count;
    }

    /** Kitchen and floor moves: sent > preparing > ready > served, or void. */
    public function setStatus(DineTabItem $item, string $status, User $by): DineTabItem
    {
        $allowed = [
            'new'       => ['void'],
            'sent'      => ['preparing', 'ready', 'void'],
            'preparing' => ['ready', 'sent', 'void'],
            'ready'     => ['served', 'preparing'],
            'served'    => [],
            'void'      => [],
        ];
        if (!in_array($status, $allowed[$item->status] ?? [], true)) {
            throw ValidationException::withMessages(['status' => ["A dish that is {$item->status} cannot be marked {$status}."]]);
        }
        if ($status === 'void' && $item->order_id) {
            throw ValidationException::withMessages(['status' => ['This dish is already paid for. Refund it from the order instead.']]);
        }

        $item->update(['status' => $status] + match ($status) {
            'ready'  => ['ready_at' => now()],
            'served' => ['served_at' => now()],
            default  => [],
        });

        // Tell the waiter once everything sent for the tab is ready.
        $tab = $item->tab;
        if ($status === 'ready' && $tab->waiter_id && $tab->waiter_id !== $by->id
            && !$tab->items()->whereIn('status', ['sent', 'preparing'])->exists()) {
            $waiter = User::find($tab->waiter_id);
            if ($waiter) {
                $this->notify->user($waiter, app('current_business'), "{$tab->displayName()}: food is ready",
                    'Everything sent to the kitchen is ready to serve.', "/app/floor/tabs/{$tab->id}", 'info');
            }
        }

        return $item->refresh();
    }

    /**
     * Take payment for the whole tab or for some of its dishes (a split bill).
     * The bill becomes a completed sale; the tab closes when nothing is left to pay.
     */
    public function pay(DineTab $tab, array $data): Order
    {
        $this->mustBeOpen($tab);

        return DB::transaction(function () use ($tab, $data) {
            $query = $tab->unpaidItems()->lockForUpdate();
            if (!empty($data['item_ids'])) {
                $query->whereIn('id', $data['item_ids']);
            }
            $items = $query->get();
            if ($items->isEmpty()) {
                throw ValidationException::withMessages(['item_ids' => ['Pick at least one unpaid dish.']]);
            }
            if (!empty($data['item_ids']) && $items->count() !== count(array_unique($data['item_ids']))) {
                throw ValidationException::withMessages(['item_ids' => ['Some of these dishes are already paid or voided.']]);
            }

            $customer = $data['customer_id'] ?? $tab->customer_id;
            $order = $this->sales->create(app('current_business'), [
                'channel'        => 'pos',
                'customer_id'    => $customer,
                'branch_id'      => $tab->branch_id,
                'notes'          => trim($tab->displayName() . ", {$tab->number}" . ($tab->guests > 1 ? ", {$tab->guests} guests" : '')),
                'discount'       => $data['discount'] ?? 0,
                'coupon_code'    => $data['coupon_code'] ?? null,
                'loyalty_points' => $data['loyalty_points'] ?? 0,
                'complete'       => true,
                'payments'       => $data['payments'] ?? [],
                'items'          => $items->map(fn (DineTabItem $i) => [
                    'product_id' => $i->product_id, 'quantity' => (float) $i->quantity, 'unit_price' => (float) $i->unit_price,
                ])->all(),
            ]);

            // "Paid by card" with no amount: the exact bill total, worked out here.
            if (!empty($data['method']) && empty($data['payments']) && (float) $order->total > 0) {
                $this->sales->addPayment($order, (float) $order->total, $data['method'], $data['reference'] ?? null);
                $data['payments'] = [['amount' => (float) $order->total]];
            }

            // Walk-in guests pay in full; a known customer may run an account.
            $paid = (float) collect($data['payments'] ?? [])->sum('amount');
            if (!$customer && $paid + 0.004 < (float) $order->total) {
                throw ValidationException::withMessages(['payments' => [sprintf('The bill is %s; %s is not enough. Pick a customer to put the rest on their account.',
                    number_format((float) $order->total, 2), number_format($paid, 2))]]);
            }

            DineTabItem::whereIn('id', $items->pluck('id'))->update(['order_id' => $order->id]);
            if (!$tab->unpaidItems()->exists()) {
                $tab->update(['status' => 'closed', 'closed_at' => now()]);
            }

            return $order;
        });
    }

    public function move(DineTab $tab, int $tableId): DineTab
    {
        $this->mustBeOpen($tab);
        return DB::transaction(function () use ($tab, $tableId) {
            $table = DiningTable::lockForUpdate()->findOrFail($tableId);
            if (DineTab::where('table_id', $table->id)->where('status', 'open')->whereKeyNot($tab->id)->exists()) {
                throw ValidationException::withMessages(['table_id' => ["{$table->name} already has an open tab."]]);
            }
            $tab->update(['table_id' => $table->id, 'branch_id' => $table->branch_id ?? $tab->branch_id]);
            return $tab->refresh();
        });
    }

    public function cancel(DineTab $tab): DineTab
    {
        $this->mustBeOpen($tab);
        if ($tab->items()->whereNotNull('order_id')->exists()) {
            throw ValidationException::withMessages(['status' => ['Part of this tab is paid. Void the remaining dishes instead.']]);
        }
        $tab->items()->update(['status' => 'void']);
        $tab->update(['status' => 'cancelled', 'closed_at' => now()]);
        return $tab->refresh();
    }

    /** The bill as the guest sees it: lines, tax and what is left to pay. */
    public function totals(DineTab $tab): array
    {
        $lines = $tab->items->where('status', '!=', 'void');
        $unpaid = $lines->whereNull('order_id');
        $taxOf = fn ($set) => round($set->sum(fn (DineTabItem $i) => $i->lineTotal() * (float) ($i->product?->tax_rate ?? 0) / 100), 2);

        return [
            'subtotal' => round($lines->sum(fn ($i) => $i->lineTotal()), 2),
            'tax'      => $taxOf($lines),
            'paid'     => round((float) Order::whereIn('id', $lines->pluck('order_id')->filter()->unique())->sum('total'), 2),
            'due'      => round($unpaid->sum(fn ($i) => $i->lineTotal()) + $taxOf($unpaid), 2),
            'unsent'   => $lines->where('status', 'new')->count(),
            'ready'    => $lines->where('status', 'ready')->count(),
        ];
    }

    private function mustBeOpen(DineTab $tab): void
    {
        if ($tab->status !== 'open') {
            throw ValidationException::withMessages(['status' => ["This tab is {$tab->status}."]]);
        }
    }
}
