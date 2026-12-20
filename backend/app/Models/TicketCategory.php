<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TicketCategory extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'internal', 'sla_hours', 'default_assignee_id', 'position'];

    protected function casts(): array { return ['internal' => 'boolean', 'sla_hours' => 'integer', 'position' => 'integer']; }

    public function defaultAssignee(): BelongsTo { return $this->belongsTo(User::class, 'default_assignee_id'); }
}
