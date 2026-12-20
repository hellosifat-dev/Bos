<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphTo;

class Activity extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'subject_type', 'subject_id', 'type', 'title', 'notes', 'due_at', 'done_at', 'assigned_to', 'created_by'];

    protected function casts(): array { return ['due_at' => 'datetime', 'done_at' => 'datetime']; }

    /** Short names in the API instead of class names. */
    public const SUBJECTS = ['lead' => Lead::class, 'deal' => Deal::class, 'customer' => Customer::class];

    public function subject(): MorphTo { return $this->morphTo(); }
    public function assignee(): BelongsTo { return $this->belongsTo(User::class, 'assigned_to'); }
    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
}
