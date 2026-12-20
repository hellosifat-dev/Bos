<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Customer extends Model
{
    use BusinessScoped, SoftDeletes;

    protected $fillable = [
        'tenant_id', 'business_id', 'name', 'email', 'phone', 'address', 'tax_number', 'notes', 'status',
        'customer_group', 'credit_limit', 'payment_terms_days', 'loyalty_points', 'birthday',
    ];

    protected function casts(): array
    {
        return ['credit_limit' => 'decimal:2', 'loyalty_points' => 'decimal:2', 'birthday' => 'date:Y-m-d'];
    }

    public function orders(): HasMany { return $this->hasMany(Order::class); }
    public function loyalty(): HasMany { return $this->hasMany(LoyaltyTransaction::class)->latest('id'); }
    public function quotations(): HasMany { return $this->hasMany(Quotation::class); }

    /** What this customer still owes across completed sales. */
    public function outstanding(): float
    {
        return round((float) $this->orders()->where('status', 'completed')->get()->sum(fn (Order $o) => max($o->balance_due, 0)), 2);
    }
}
