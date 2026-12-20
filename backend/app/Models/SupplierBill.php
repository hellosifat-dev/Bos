<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupplierBill extends Model
{
    use BusinessScoped;

    protected $fillable = [
        'tenant_id', 'business_id', 'sequence', 'number', 'supplier_id', 'purchase_order_id', 'account_id',
        'supplier_reference', 'bill_date', 'due_date', 'total', 'paid_total', 'returned_total', 'status',
        'description', 'created_by',
    ];

    protected $appends = ['balance_due'];

    protected function casts(): array
    {
        return [
            'bill_date' => 'date', 'due_date' => 'date',
            'total' => 'decimal:2', 'paid_total' => 'decimal:2', 'returned_total' => 'decimal:2',
        ];
    }

    /** What is still owed; negative when the supplier owes us (returns after payment). */
    public function getBalanceDueAttribute(): float
    {
        return round((float) $this->total - (float) $this->returned_total - (float) $this->paid_total, 2);
    }

    public function refreshStatus(): void
    {
        $this->status = $this->balance_due <= 0 ? 'paid' : ((float) $this->paid_total > 0 ? 'partial' : 'unpaid');
        $this->save();
    }

    public function supplier(): BelongsTo { return $this->belongsTo(Supplier::class); }
    public function purchaseOrder(): BelongsTo { return $this->belongsTo(PurchaseOrder::class); }
    public function account(): BelongsTo { return $this->belongsTo(Account::class); }
    public function payments(): HasMany { return $this->hasMany(SupplierPayment::class); }
}
