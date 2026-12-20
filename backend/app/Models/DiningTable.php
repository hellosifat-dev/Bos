<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class DiningTable extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'branch_id', 'name', 'area', 'seats', 'position', 'active'];

    protected function casts(): array { return ['seats' => 'integer', 'position' => 'integer', 'active' => 'boolean']; }

    public function branch(): BelongsTo { return $this->belongsTo(Branch::class); }

    /** The tab currently open at this table, if any. */
    public function openTab(): HasOne { return $this->hasOne(DineTab::class, 'table_id')->where('status', 'open'); }
}
