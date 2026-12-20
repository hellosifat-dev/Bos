<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class Appointment extends Model
{
    use BusinessScoped, SoftDeletes;

    public const STATUSES = ['booked', 'confirmed', 'arrived', 'completed', 'no_show', 'cancelled'];
    /** Bookings that still take up the staff member's time. */
    public const HOLDING = ['booked', 'confirmed', 'arrived', 'completed'];

    protected $fillable = [
        'tenant_id', 'business_id', 'branch_id', 'customer_id', 'contact_name', 'contact_phone', 'staff_id', 'product_id',
        'starts_at', 'ends_at', 'status', 'price', 'notes', 'order_id', 'created_by',
    ];

    protected function casts(): array
    {
        return ['starts_at' => 'datetime', 'ends_at' => 'datetime', 'price' => 'decimal:2'];
    }

    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function staff(): BelongsTo { return $this->belongsTo(User::class, 'staff_id'); }
    public function service(): BelongsTo { return $this->belongsTo(Product::class, 'product_id')->withTrashed(); }
    public function order(): BelongsTo { return $this->belongsTo(Order::class); }

    public function scopeOverlapping(Builder $q, int $staffId, $start, $end, ?int $except = null): Builder
    {
        return $q->where('staff_id', $staffId)->whereIn('status', self::HOLDING)
            ->where('starts_at', '<', $end)->where('ends_at', '>', $start)
            ->when($except, fn ($q2) => $q2->whereKeyNot($except));
    }
}
