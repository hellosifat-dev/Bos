<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Quotation extends Model
{
    use BusinessScoped;

    protected $fillable = [
        'tenant_id', 'business_id', 'sequence', 'number', 'customer_id', 'deal_id', 'status', 'quote_date', 'valid_until',
        'subtotal', 'discount_total', 'tax_total', 'total', 'discount', 'notes', 'terms', 'order_id', 'created_by',
    ];

    protected $appends = ['expired'];

    protected function casts(): array
    {
        return [
            'quote_date' => 'date:Y-m-d', 'valid_until' => 'date:Y-m-d',
            'subtotal' => 'decimal:2', 'discount_total' => 'decimal:2', 'tax_total' => 'decimal:2', 'total' => 'decimal:2', 'discount' => 'decimal:2',
        ];
    }

    public function getExpiredAttribute(): bool
    {
        return in_array($this->status, ['draft', 'sent'], true) && $this->valid_until && $this->valid_until->endOfDay()->isPast();
    }

    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function deal(): BelongsTo { return $this->belongsTo(Deal::class)->withTrashed(); }
    public function order(): BelongsTo { return $this->belongsTo(Order::class); }
    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function items(): HasMany { return $this->hasMany(QuotationItem::class); }
}
