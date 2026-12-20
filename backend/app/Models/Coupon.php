<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;

class Coupon extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'code', 'description', 'type', 'value', 'min_order', 'max_discount', 'max_uses', 'used_count', 'starts_at', 'ends_at', 'status'];

    protected function casts(): array
    {
        return ['value' => 'decimal:2', 'min_order' => 'decimal:2', 'max_discount' => 'decimal:2', 'starts_at' => 'date:Y-m-d', 'ends_at' => 'date:Y-m-d'];
    }

    /** Why this coupon cannot be used on an order of $amount, or null when it can. */
    public function problemFor(float $amount): ?string
    {
        $today = now()->toDateString();
        return match (true) {
            $this->status !== 'active'                                   => 'This code is switched off.',
            $this->starts_at && $this->starts_at->toDateString() > $today => 'This code is not valid yet.',
            $this->ends_at && $this->ends_at->toDateString() < $today     => 'This code has expired.',
            $this->max_uses !== null && $this->used_count >= $this->max_uses => 'This code has been used up.',
            $amount + 0.004 < (float) $this->min_order                    => 'Spend at least ' . number_format((float) $this->min_order, 2) . ' to use this code.',
            default                                                       => null,
        };
    }

    public function discountFor(float $amount): float
    {
        $off = $this->type === 'percent' ? $amount * (float) $this->value / 100 : (float) $this->value;
        if ($this->max_discount !== null) {
            $off = min($off, (float) $this->max_discount);
        }
        return round(max(min($off, $amount), 0), 2);
    }
}
