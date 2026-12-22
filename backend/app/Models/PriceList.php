<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Prices for one customer group: set prices per product, quantity breaks, and a discount on everything else. */
class PriceList extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'customer_group', 'discount_percent', 'active', 'notes'];

    protected function casts(): array { return ['discount_percent' => 'decimal:2', 'active' => 'boolean']; }

    public function items(): HasMany { return $this->hasMany(PriceListItem::class)->orderBy('product_id')->orderBy('min_quantity'); }
}
