<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Goods on their way to a customer: packed, out with a driver, delivered or not. */
class Delivery extends Model
{
    use BusinessScoped, Concerns\StoresPlainDates;

    protected array $plainDates = ['scheduled_for'];

    public const STATUSES = ['pending', 'packed', 'dispatched', 'delivered', 'failed', 'cancelled'];

    protected $fillable = [
        'tenant_id', 'business_id', 'branch_id', 'sequence', 'number', 'order_id', 'customer_id', 'contact_name', 'phone',
        'address', 'area', 'driver_id', 'vehicle', 'status', 'scheduled_for', 'cod_amount', 'collected_amount',
        'received_by', 'failure_reason', 'notes', 'created_by', 'packed_at', 'dispatched_at', 'delivered_at',
    ];

    protected function casts(): array
    {
        return [
            'scheduled_for' => 'date:Y-m-d', 'cod_amount' => 'decimal:2', 'collected_amount' => 'decimal:2',
            'packed_at' => 'datetime', 'dispatched_at' => 'datetime', 'delivered_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo { return $this->belongsTo(Order::class); }
    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function driver(): BelongsTo { return $this->belongsTo(User::class, 'driver_id'); }
    public function branch(): BelongsTo { return $this->belongsTo(Branch::class); }
}
