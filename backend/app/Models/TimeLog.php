<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TimeLog extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['date'];

    protected $fillable = ['tenant_id', 'business_id', 'task_id', 'project_id', 'user_id', 'date', 'minutes', 'note'];

    protected function casts(): array { return ['date' => 'date:Y-m-d', 'minutes' => 'integer']; }

    public function task(): BelongsTo { return $this->belongsTo(Task::class); }
    public function user(): BelongsTo { return $this->belongsTo(User::class); }
}
