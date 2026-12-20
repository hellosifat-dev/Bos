<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class Task extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['due_date'];

    public const STATUSES = ['todo', 'doing', 'review', 'done'];
    public const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

    protected $fillable = ['tenant_id', 'business_id', 'project_id', 'title', 'description', 'status', 'priority', 'assignee_id', 'due_date', 'estimate_hours', 'position', 'completed_at', 'created_by'];

    protected function casts(): array { return ['due_date' => 'date:Y-m-d', 'completed_at' => 'datetime', 'estimate_hours' => 'decimal:2']; }

    public function project(): BelongsTo { return $this->belongsTo(Project::class)->withTrashed(); }
    public function assignee(): BelongsTo { return $this->belongsTo(User::class, 'assignee_id'); }
    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function checklist(): HasMany { return $this->hasMany(TaskChecklistItem::class)->orderBy('position')->orderBy('id'); }
    public function comments(): HasMany { return $this->hasMany(TaskComment::class)->latest('id'); }
    public function timeLogs(): HasMany { return $this->hasMany(TimeLog::class)->latest('date'); }
    public function attachments(): MorphMany { return $this->morphMany(Document::class, 'attachable')->latest('id'); }
}
