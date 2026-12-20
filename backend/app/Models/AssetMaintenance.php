<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class AssetMaintenance extends Model
{
    use \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['date'];
    protected $table = 'asset_maintenance';

    protected $fillable = ['asset_id', 'date', 'description', 'vendor', 'cost', 'journal_entry_id', 'by'];

    protected function casts(): array { return ['date' => 'date:Y-m-d', 'cost' => 'decimal:2']; }
}
