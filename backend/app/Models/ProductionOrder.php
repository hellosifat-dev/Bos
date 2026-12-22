<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One production run: materials out of the warehouse, finished goods in. */
class ProductionOrder extends Model
{
    use BusinessScoped, Concerns\StoresPlainDates;

    protected array $plainDates = ['planned_for'];

    public const STATUSES = ['draft', 'in_progress', 'completed', 'cancelled'];

    protected $fillable = [
        'tenant_id', 'business_id', 'branch_id', 'sequence', 'number', 'bom_id', 'product_id', 'warehouse_id',
        'quantity', 'produced_quantity', 'status', 'planned_for', 'extra_cost', 'material_cost', 'unit_cost',
        'assigned_to', 'created_by', 'notes', 'started_at', 'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3', 'produced_quantity' => 'decimal:3', 'extra_cost' => 'decimal:2',
            'material_cost' => 'decimal:2', 'unit_cost' => 'decimal:4', 'planned_for' => 'date:Y-m-d',
            'started_at' => 'datetime', 'completed_at' => 'datetime',
        ];
    }

    public function bom(): BelongsTo { return $this->belongsTo(Bom::class); }
    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }
    public function warehouse(): BelongsTo { return $this->belongsTo(Warehouse::class); }
    public function assignee(): BelongsTo { return $this->belongsTo(User::class, 'assigned_to'); }
    public function lines(): HasMany { return $this->hasMany(ProductionOrderLine::class); }
}
