<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Supplier extends Model
{
    use BusinessScoped, SoftDeletes;

    protected $fillable = [
        'tenant_id', 'business_id', 'name', 'code', 'contact_person', 'email', 'phone', 'address',
        'tax_number', 'payment_terms_days', 'opening_balance', 'notes', 'status',
    ];

    protected function casts(): array
    {
        return ['opening_balance' => 'decimal:2', 'payment_terms_days' => 'integer'];
    }

    public function bills(): HasMany { return $this->hasMany(SupplierBill::class); }
    public function purchaseOrders(): HasMany { return $this->hasMany(PurchaseOrder::class); }
    public function payments(): HasMany { return $this->hasMany(SupplierPayment::class); }
}
