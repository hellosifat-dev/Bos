<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductionOrderLine extends Model
{
    public $timestamps = false;

    protected $fillable = ['production_order_id', 'product_id', 'quantity', 'used_quantity', 'unit_cost'];

    protected function casts(): array { return ['quantity' => 'decimal:3', 'used_quantity' => 'decimal:3', 'unit_cost' => 'decimal:4']; }

    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }
}
