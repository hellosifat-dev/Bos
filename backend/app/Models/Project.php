<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Project extends Model
{
    use BusinessScoped, SoftDeletes, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['start_date', 'due_date'];

    public const STATUSES = ['planning', 'active', 'on_hold', 'done', 'cancelled'];

    protected $fillable = ['tenant_id', 'business_id', 'name', 'code', 'customer_id', 'manager_id', 'status', 'start_date', 'due_date', 'budget', 'color', 'description', 'created_by'];

    protected function casts(): array { return ['start_date' => 'date:Y-m-d', 'due_date' => 'date:Y-m-d', 'budget' => 'decimal:2']; }

    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function manager(): BelongsTo { return $this->belongsTo(User::class, 'manager_id'); }
    public function members(): BelongsToMany { return $this->belongsToMany(User::class, 'project_members')->withTimestamps(); }
    public function tasks(): HasMany { return $this->hasMany(Task::class); }
    public function timeLogs(): HasMany { return $this->hasMany(TimeLog::class); }

    /** Whether a user may see this project: managers of projects see all, others only theirs. */
    public function involves(int $userId): bool
    {
        return $this->manager_id === $userId || $this->created_by === $userId
            || $this->members()->where('users.id', $userId)->exists();
    }
}
