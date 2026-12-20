<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LoyaltyTransaction extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'customer_id', 'order_id', 'type', 'points', 'note', 'created_by'];

    protected function casts(): array { return ['points' => 'decimal:2']; }

    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function order(): BelongsTo { return $this->belongsTo(Order::class); }
}
