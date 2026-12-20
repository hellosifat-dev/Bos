<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;

class DepreciationRun extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'period', 'total', 'assets_count', 'journal_entry_id', 'created_by'];

    protected function casts(): array { return ['total' => 'decimal:2']; }
}
