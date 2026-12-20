<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DineTabItem extends Model
{
    /** Kitchen flow: new (not sent yet) > sent > preparing > ready > served. */
    public const KITCHEN = ['sent', 'preparing', 'ready'];

    protected $fillable = [
        'tab_id', 'product_id', 'name', 'quantity', 'unit_price', 'options', 'note', 'status', 'order_id',
        'sent_at', 'ready_at', 'served_at',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3', 'unit_price' => 'decimal:2', 'options' => 'array',
            'sent_at' => 'datetime', 'ready_at' => 'datetime', 'served_at' => 'datetime',
        ];
    }

    public function tab(): BelongsTo { return $this->belongsTo(DineTab::class, 'tab_id'); }
    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }

    public function lineTotal(): float { return round((float) $this->quantity * (float) $this->unit_price, 2); }
}
