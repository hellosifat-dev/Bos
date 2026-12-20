<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Notice extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['expires_at'];

    protected $fillable = ['tenant_id', 'business_id', 'title', 'body', 'audience', 'department_id', 'branch_id', 'pinned', 'expires_at', 'created_by'];

    protected function casts(): array { return ['pinned' => 'boolean', 'expires_at' => 'date:Y-m-d']; }

    public function author(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function department(): BelongsTo { return $this->belongsTo(Department::class); }
    public function branch(): BelongsTo { return $this->belongsTo(Branch::class); }
    public function reads(): HasMany { return $this->hasMany(NoticeRead::class); }

    /** Notices meant for this person: everyone's, their department's or their branch's. */
    public function scopeFor(Builder $q, ?Employee $employee): Builder
    {
        return $q->where(function ($w) use ($employee) {
            $w->where('audience', 'all');
            if ($employee?->department_id) {
                $w->orWhere(fn ($d) => $d->where('audience', 'department')->where('department_id', $employee->department_id));
            }
            if ($employee?->branch_id) {
                $w->orWhere(fn ($b) => $b->where('audience', 'branch')->where('branch_id', $employee->branch_id));
            }
        });
    }
}
