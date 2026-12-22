<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BomLine extends Model
{
    public $timestamps = false;

    protected $fillable = ['bom_id', 'product_id', 'quantity', 'note'];

    protected function casts(): array { return ['quantity' => 'decimal:3']; }

    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }
}
