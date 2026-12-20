<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Lead extends Model
{
    use BusinessScoped, SoftDeletes;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'company', 'email', 'phone', 'source', 'status', 'estimated_value', 'owner_id', 'customer_id', 'notes'];

    protected function casts(): array { return ['estimated_value' => 'decimal:2']; }

    public function owner(): BelongsTo { return $this->belongsTo(User::class, 'owner_id'); }
    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function deals(): HasMany { return $this->hasMany(Deal::class); }
    public function activities(): MorphMany { return $this->morphMany(Activity::class, 'subject')->latest('id'); }
}
