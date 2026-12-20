<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierPayment extends Model
{
    use BusinessScoped;

    protected $fillable = [
        'tenant_id', 'business_id', 'supplier_id', 'supplier_bill_id', 'amount', 'method', 'reference', 'paid_at', 'created_by',
    ];

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'paid_at' => 'datetime'];
    }

    public function supplier(): BelongsTo { return $this->belongsTo(Supplier::class); }
    public function bill(): BelongsTo { return $this->belongsTo(SupplierBill::class, 'supplier_bill_id'); }
    public function payer(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
}
