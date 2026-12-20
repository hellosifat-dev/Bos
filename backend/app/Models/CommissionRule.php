<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CommissionRule extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'employee_id', 'rate', 'min_sale', 'active'];

    protected function casts(): array { return ['rate' => 'decimal:2', 'min_sale' => 'decimal:2', 'active' => 'boolean']; }

    public function employee(): BelongsTo { return $this->belongsTo(Employee::class)->withTrashed(); }
}
