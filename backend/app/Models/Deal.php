<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Deal extends Model
{
    use BusinessScoped, SoftDeletes;

    protected $fillable = ['tenant_id', 'business_id', 'title', 'customer_id', 'lead_id', 'stage_id', 'value', 'expected_close', 'owner_id', 'status', 'lost_reason', 'closed_at', 'notes'];

    protected function casts(): array
    {
        return ['value' => 'decimal:2', 'expected_close' => 'date:Y-m-d', 'closed_at' => 'datetime'];
    }

    public function stage(): BelongsTo { return $this->belongsTo(PipelineStage::class, 'stage_id'); }
    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function lead(): BelongsTo { return $this->belongsTo(Lead::class)->withTrashed(); }
    public function owner(): BelongsTo { return $this->belongsTo(User::class, 'owner_id'); }
    public function quotations(): HasMany { return $this->hasMany(Quotation::class); }
    public function activities(): MorphMany { return $this->morphMany(Activity::class, 'subject')->latest('id'); }
}
