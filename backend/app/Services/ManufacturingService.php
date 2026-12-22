<?php

namespace App\Services;

use App\Models\Bom;
use App\Models\Business;
use App\Models\Product;
use App\Models\ProductionOrder;
use App\Models\Stock;
use App\Models\Warehouse;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Production: a bill of materials says what one batch needs; a production
 * order takes the materials out of a warehouse and puts the finished goods in,
 * at a cost of the materials used plus labour and other costs.
 */
class ManufacturingService
{
    public function __construct(
        private InventoryService $inventory,
        private AccountingService $accounting,
        private NotifyService $notify,
    ) {}

    /** Save a BOM and its lines. $lines: [{product_id, quantity, note?}] */
    public function saveBom(array $data, ?Bom $bom = null): Bom
    {
        $lines = $data['lines'] ?? null;
        unset($data['lines']);

        return DB::transaction(function () use ($data, $lines, $bom) {
            $bom = $bom ? tap($bom)->update($data) : Bom::create($data);
            if (is_array($lines)) {
                $this->checkLines($bom->product_id, $lines);
                $bom->lines()->delete();
                foreach ($lines as $line) {
                    $bom->lines()->create([
                        'product_id' => $line['product_id'],
                        'quantity'   => round((float) $line['quantity'], 3),
                        'note'       => $line['note'] ?? null,
                    ]);
                }
            }
            return $bom->load('lines.product', 'product');
        });
    }

    /** What one batch costs today, from the materials' current average cost. */
    public function bomCost(Bom $bom): array
    {
        $bom->loadMissing('lines.product');
        $materials = round($bom->lines->sum(fn ($l) => (float) $l->quantity * (float) $l->product?->cost_price), 2);
        $batch = round($materials + (float) $bom->extra_cost, 2);
        $out = max((float) $bom->output_quantity, 0.001);

        return [
            'materials'  => $materials,
            'extra'      => (float) $bom->extra_cost,
            'batch'      => $batch,
            'per_unit'   => round($batch / $out, 2),
            'sell_price' => (float) $bom->product?->sell_price,
            'margin'     => $bom->product && (float) $bom->product->sell_price > 0
                ? round(((float) $bom->product->sell_price - $batch / $out) / (float) $bom->product->sell_price * 100, 1)
                : null,
        ];
    }

    /**
     * Plan a production run. From a BOM the materials are scaled to the quantity;
     * without one, pass product_id and lines.
     */
    public function plan(Business $business, array $data): ProductionOrder
    {
        return DB::transaction(function () use ($business, $data) {
            $bom = !empty($data['bom_id']) ? Bom::with('lines')->findOrFail($data['bom_id']) : null;
            $productId = $bom?->product_id ?? $data['product_id'] ?? null;
            if (!$productId) {
                throw ValidationException::withMessages(['product_id' => ['Choose what to make.']]);
            }
            $product = Product::findOrFail($productId);
            if (!$product->track_stock || $product->type === 'service') {
                throw ValidationException::withMessages(['product_id' => ["{$product->name} does not track stock, so it cannot be produced."]]);
            }

            $quantity = round((float) $data['quantity'], 3);
            if ($bom) {
                $factor = $quantity / max((float) $bom->output_quantity, 0.001);
                $lines = $bom->lines->map(fn ($l) => [
                    'product_id' => $l->product_id,
                    'quantity'   => round((float) $l->quantity * $factor, 3),
                ])->all();
                $extra = array_key_exists('extra_cost', $data) && $data['extra_cost'] !== null
                    ? (float) $data['extra_cost']
                    : round((float) $bom->extra_cost * $factor, 2);
            } else {
                $lines = $data['lines'] ?? [];
                $extra = (float) ($data['extra_cost'] ?? 0);
            }
            if (!$lines) {
                throw ValidationException::withMessages(['lines' => ['Add the materials this run uses.']]);
            }
            $this->checkLines($product->id, $lines);

            Business::whereKey($business->id)->lockForUpdate()->first();
            $sequence = (int) ProductionOrder::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;

            $order = ProductionOrder::create([
                'branch_id'    => $data['branch_id'] ?? null,
                'sequence'     => $sequence,
                'number'       => sprintf('MO-%05d', $sequence),
                'bom_id'       => $bom?->id,
                'product_id'   => $product->id,
                'warehouse_id' => $data['warehouse_id'],
                'quantity'     => $quantity,
                'status'       => 'draft',
                'planned_for'  => $data['planned_for'] ?? null,
                'extra_cost'   => round($extra, 2),
                'assigned_to'  => $data['assigned_to'] ?? null,
                'created_by'   => auth()->id(),
                'notes'        => $data['notes'] ?? null,
            ]);
            foreach ($lines as $line) {
                $order->lines()->create([
                    'product_id' => $line['product_id'],
                    'quantity'   => round((float) $line['quantity'], 3),
                ]);
            }

            if ($order->assigned_to && $order->assigned_to !== auth()->id()) {
                $this->notify->user(\App\Models\User::find($order->assigned_to), $business, "Production run {$order->number}",
                    "Make {$this->qty($quantity)} × {$product->name}.", "/app/production/{$order->id}");
            }

            return $order;
        });
    }

    /** Materials short in the warehouse for this run: [{product_id, name, needed, available, short}] */
    public function shortages(ProductionOrder $order): array
    {
        $order->loadMissing('lines.product');
        $out = [];
        foreach ($order->lines as $line) {
            $available = (float) Stock::withoutGlobalScopes()
                ->where('product_id', $line->product_id)->where('warehouse_id', $order->warehouse_id)->value('quantity');
            $needed = (float) $line->quantity;
            if ($available + 0.0005 < $needed) {
                $out[] = [
                    'product_id' => $line->product_id,
                    'name'       => $line->product?->name,
                    'needed'     => $needed,
                    'available'  => $available,
                    'short'      => round($needed - $available, 3),
                ];
            }
        }
        return $out;
    }

    public function start(ProductionOrder $order): ProductionOrder
    {
        return DB::transaction(function () use ($order) {
            $order = ProductionOrder::lockForUpdate()->findOrFail($order->id);
            if ($order->status !== 'draft') {
                throw ValidationException::withMessages(['status' => ['Only a planned run can be started.']]);
            }
            if ($short = $this->shortages($order)) {
                $names = collect($short)->map(fn ($s) => "{$s['name']} (short {$this->qty($s['short'])})")->implode(', ');
                throw ValidationException::withMessages(['lines' => ["Not enough material in stock: {$names}."]]);
            }
            $order->update(['status' => 'in_progress', 'started_at' => now()]);
            return $order;
        });
    }

    /**
     * Finish a run: take out the materials actually used and put in the goods made.
     * $data: produced_quantity?, extra_cost?, lines?: [{id, used_quantity}]
     */
    public function complete(ProductionOrder $order, array $data = []): ProductionOrder
    {
        return DB::transaction(function () use ($order, $data) {
            // One at a time per business: the average cost is read, worked out and written back.
            Business::whereKey($order->business_id)->lockForUpdate()->first();
            $order = ProductionOrder::with('lines.product', 'product', 'warehouse')->lockForUpdate()->findOrFail($order->id);
            if (!in_array($order->status, ['draft', 'in_progress'], true)) {
                throw ValidationException::withMessages(['status' => ['This run is already closed.']]);
            }

            $produced = round((float) ($data['produced_quantity'] ?? $order->quantity), 3);
            if ($produced <= 0) {
                throw ValidationException::withMessages(['produced_quantity' => ['Enter how many were made.']]);
            }
            $extra = array_key_exists('extra_cost', $data) && $data['extra_cost'] !== null
                ? round((float) $data['extra_cost'], 2)
                : (float) $order->extra_cost;
            $used = collect($data['lines'] ?? [])->keyBy('id');

            $warehouse = $order->warehouse;
            $materialCost = 0.0;
            foreach ($order->lines as $line) {
                $qty = round((float) ($used[$line->id]['used_quantity'] ?? $line->quantity), 3);
                $unit = (float) $line->product->cost_price;
                if ($qty > 0) {
                    $this->inventory->move($line->product, $warehouse, -$qty, 'production_out', $order, "Used in {$order->number}", $unit);
                }
                $line->update(['used_quantity' => $qty, 'unit_cost' => $unit]);
                $materialCost += $qty * $unit;
            }
            $materialCost = round($materialCost, 2);
            $unitCost = round(($materialCost + $extra) / $produced, 4);

            $product = $order->product;
            $this->moveAverageCost($product, $produced, $unitCost);
            $this->inventory->move($product, $warehouse, $produced, 'production_in', $order, "Made in {$order->number}", $unitCost);

            // Materials only move inside inventory; labour and other costs are
            // added to the stock value and taken off the expenses they came from.
            if ($extra > 0) {
                $business = Business::find($order->business_id);
                $this->accounting->post($business, now()->toDateString(), "Production {$order->number}: {$product->name}", [
                    ['account' => $this->accounting->account($business, 'inventory'), 'debit' => $extra],
                    ['account' => $this->accounting->account($business, 'production_absorbed'), 'credit' => $extra],
                ], $order, $order->number);
            }

            $order->update([
                'status'            => 'completed',
                'produced_quantity' => $produced,
                'extra_cost'        => $extra,
                'material_cost'     => $materialCost,
                'unit_cost'         => $unitCost,
                'started_at'        => $order->started_at ?? now(),
                'completed_at'      => now(),
            ]);

            return $order->fresh(['lines.product', 'product', 'warehouse']);
        });
    }

    public function cancel(ProductionOrder $order): ProductionOrder
    {
        return DB::transaction(function () use ($order) {
            // Read again under the lock, so a run finished in the meantime is not overwritten.
            $order = ProductionOrder::lockForUpdate()->findOrFail($order->id);
            if (!in_array($order->status, ['draft', 'in_progress'], true)) {
                throw ValidationException::withMessages(['status' => ['This run is already closed.']]);
            }
            $order->update(['status' => 'cancelled']);
            return $order;
        });
    }

    /** A product cannot be one of its own materials, and each material must track stock. */
    private function checkLines(int $productId, array $lines): void
    {
        $seen = [];
        foreach ($lines as $i => $line) {
            $id = (int) ($line['product_id'] ?? 0);
            if ($id === $productId) {
                throw ValidationException::withMessages(["lines.{$i}.product_id" => ['A product cannot be a material of itself.']]);
            }
            if (isset($seen[$id])) {
                throw ValidationException::withMessages(["lines.{$i}.product_id" => ['This material is listed twice.']]);
            }
            $seen[$id] = true;
            $material = Product::find($id);
            if (!$material || !$material->track_stock || $material->type === 'service') {
                throw ValidationException::withMessages(["lines.{$i}.product_id" => ['Materials must be stocked products.']]);
            }
            if ((float) ($line['quantity'] ?? 0) <= 0) {
                throw ValidationException::withMessages(["lines.{$i}.quantity" => ['Enter a quantity above zero.']]);
            }
        }
    }

    /** Weighted average: (stock on hand × old cost + made × unit cost) ÷ new stock. */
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

    private function qty(float $q): string
    {
        return rtrim(rtrim(number_format($q, 3, '.', ''), '0'), '.');
    }
}
