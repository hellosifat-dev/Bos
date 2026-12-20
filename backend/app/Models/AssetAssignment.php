<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AssetAssignment extends Model
{
    use \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['assigned_at', 'returned_at'];
    protected $fillable = ['asset_id', 'employee_id', 'assigned_at', 'returned_at', 'condition_out', 'condition_in', 'by'];

    protected function casts(): array { return ['assigned_at' => 'date:Y-m-d', 'returned_at' => 'date:Y-m-d']; }

    public function employee(): BelongsTo { return $this->belongsTo(Employee::class); }
    public function asset(): BelongsTo { return $this->belongsTo(Asset::class); }
}
