<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PriceListItem extends Model
{
    public $timestamps = false;

    protected $fillable = ['price_list_id', 'product_id', 'min_quantity', 'price'];

    protected function casts(): array { return ['min_quantity' => 'decimal:3', 'price' => 'decimal:2']; }

    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }
}
