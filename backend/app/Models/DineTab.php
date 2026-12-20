<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A running bill: dishes ordered at a table (or for takeaway) until it is paid. */
class DineTab extends Model
{
    use BusinessScoped;

    protected $fillable = [
        'tenant_id', 'business_id', 'branch_id', 'table_id', 'sequence', 'number', 'status', 'guests', 'label',
        'customer_id', 'waiter_id', 'notes', 'opened_at', 'closed_at',
    ];

    protected function casts(): array
    {
        return ['guests' => 'integer', 'opened_at' => 'datetime', 'closed_at' => 'datetime'];
    }

    public function table(): BelongsTo { return $this->belongsTo(DiningTable::class, 'table_id'); }
    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function waiter(): BelongsTo { return $this->belongsTo(User::class, 'waiter_id'); }
    public function items(): HasMany { return $this->hasMany(DineTabItem::class, 'tab_id'); }

    /** Lines still to be paid (not voided, not on a bill yet). */
    public function unpaidItems(): HasMany
    {
        return $this->items()->whereNull('order_id')->where('status', '!=', 'void');
    }

    public function displayName(): string
    {
        return $this->getRelationValue('table')?->name ?? ($this->label ? "{$this->label} (takeaway)" : "Takeaway {$this->number}");
    }
}
