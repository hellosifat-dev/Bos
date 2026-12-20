<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PurchaseOrderItem extends Model
{
    protected $fillable = [
        'purchase_order_id', 'product_id', 'name', 'sku', 'quantity', 'received_quantity', 'returned_quantity',
        'unit_cost', 'line_total',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3', 'received_quantity' => 'decimal:3', 'returned_quantity' => 'decimal:3',
            'unit_cost' => 'decimal:2', 'line_total' => 'decimal:2',
        ];
    }

    public function purchaseOrder(): BelongsTo { return $this->belongsTo(PurchaseOrder::class); }
    public function product(): BelongsTo { return $this->belongsTo(Product::class); }

    public function remaining(): float
    {
        return round((float) $this->quantity - (float) $this->received_quantity, 3);
    }

    public function returnable(): float
    {
        return round((float) $this->received_quantity - (float) $this->returned_quantity, 3);
    }
}
