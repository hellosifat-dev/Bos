<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PurchaseOrder extends Model
{
    use BusinessScoped;

    protected $fillable = [
        'tenant_id', 'business_id', 'sequence', 'number', 'supplier_id', 'warehouse_id', 'branch_id', 'status',
        'order_date', 'expected_date', 'total', 'received_total', 'returned_total', 'notes',
        'created_by', 'approved_by', 'approved_at',
    ];

    protected function casts(): array
    {
        return [
            'order_date' => 'date', 'expected_date' => 'date', 'approved_at' => 'datetime',
            'total' => 'decimal:2', 'received_total' => 'decimal:2', 'returned_total' => 'decimal:2',
        ];
    }

    public function items(): HasMany { return $this->hasMany(PurchaseOrderItem::class); }
    public function bills(): HasMany { return $this->hasMany(SupplierBill::class); }
    public function supplier(): BelongsTo { return $this->belongsTo(Supplier::class); }
    public function warehouse(): BelongsTo { return $this->belongsTo(Warehouse::class); }
    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function approver(): BelongsTo { return $this->belongsTo(User::class, 'approved_by'); }
}
