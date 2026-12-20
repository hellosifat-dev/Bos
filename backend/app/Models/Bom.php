<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Bill of materials: what one batch of a product needs. */
class Bom extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'product_id', 'name', 'output_quantity', 'extra_cost', 'notes', 'active'];

    protected function casts(): array { return ['output_quantity' => 'decimal:3', 'extra_cost' => 'decimal:2', 'active' => 'boolean']; }

    public function product(): BelongsTo { return $this->belongsTo(Product::class)->withTrashed(); }
    public function lines(): HasMany { return $this->hasMany(BomLine::class); }
}
