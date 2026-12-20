<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Asset extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['purchase_date', 'retired_at'];

    protected $fillable = ['tenant_id', 'business_id', 'sequence', 'tag', 'name', 'category', 'serial_number', 'branch_id', 'location', 'purchase_date', 'cost',
        'salvage_value', 'useful_life_months', 'accumulated_depreciation', 'last_depreciated_period', 'capitalized', 'status', 'employee_id', 'retired_at', 'notes'];

    protected $appends = ['book_value', 'monthly_depreciation'];

    protected function casts(): array
    {
        return ['purchase_date' => 'date:Y-m-d', 'retired_at' => 'date:Y-m-d', 'cost' => 'decimal:2', 'salvage_value' => 'decimal:2',
            'accumulated_depreciation' => 'decimal:2', 'capitalized' => 'boolean', 'useful_life_months' => 'integer'];
    }

    public function employee(): BelongsTo { return $this->belongsTo(Employee::class); }
    public function branch(): BelongsTo { return $this->belongsTo(Branch::class); }
    public function assignments(): HasMany { return $this->hasMany(AssetAssignment::class)->latest('id'); }
    public function maintenance(): HasMany { return $this->hasMany(AssetMaintenance::class)->latest('date'); }

    public function getBookValueAttribute(): float
    {
        return round((float) $this->cost - (float) $this->accumulated_depreciation, 2);
    }

    /** Straight line: (cost − salvage) / life, never past the salvage value. */
    public function getMonthlyDepreciationAttribute(): float
    {
        if ($this->status === 'retired' || $this->useful_life_months < 1) {
            return 0.0;
        }
        $base = (float) $this->cost - (float) $this->salvage_value;
        $left = $base - (float) $this->accumulated_depreciation;
        return round(max(min($base / $this->useful_life_months, $left), 0), 2);
    }
}
