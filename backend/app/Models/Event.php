<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Event extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'title', 'description', 'kind', 'starts_at', 'ends_at', 'all_day', 'location', 'project_id', 'created_by'];

    protected function casts(): array { return ['starts_at' => 'datetime', 'ends_at' => 'datetime', 'all_day' => 'boolean']; }

    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function project(): BelongsTo { return $this->belongsTo(Project::class)->withTrashed(); }
    public function attendees(): BelongsToMany { return $this->belongsToMany(User::class, 'event_attendees')->withPivot('response')->withTimestamps(); }
}
