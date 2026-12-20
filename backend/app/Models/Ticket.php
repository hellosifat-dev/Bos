<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Ticket extends Model
{
    use BusinessScoped, SoftDeletes;

    public const STATUSES = ['open', 'pending', 'resolved', 'closed'];
    /** Still needs work from the support team. */
    public const ACTIVE = ['open', 'pending'];
    public const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
    public const CHANNELS = ['phone', 'email', 'walk_in', 'chat', 'social', 'web', 'internal'];
    /** Hours to resolve, by priority, unless the business or the category says otherwise. */
    public const SLA_HOURS = ['urgent' => 4, 'high' => 8, 'normal' => 24, 'low' => 72];

    protected $fillable = ['tenant_id', 'business_id', 'branch_id', 'sequence', 'number', 'kind', 'subject', 'description', 'status', 'priority',
        'channel', 'category_id', 'customer_id', 'order_id', 'contact_name', 'contact_phone', 'contact_email', 'requester_id', 'assignee_id',
        'created_by', 'due_at', 'first_response_at', 'resolved_at', 'closed_at', 'last_activity_at'];

    protected function casts(): array
    {
        return ['due_at' => 'datetime', 'first_response_at' => 'datetime', 'resolved_at' => 'datetime', 'closed_at' => 'datetime',
            'last_activity_at' => 'datetime', 'sequence' => 'integer'];
    }

    public function category(): BelongsTo { return $this->belongsTo(TicketCategory::class, 'category_id'); }
    public function customer(): BelongsTo { return $this->belongsTo(Customer::class)->withTrashed(); }
    public function order(): BelongsTo { return $this->belongsTo(Order::class); }
    public function branch(): BelongsTo { return $this->belongsTo(Branch::class); }
    public function requester(): BelongsTo { return $this->belongsTo(User::class, 'requester_id'); }
    public function assignee(): BelongsTo { return $this->belongsTo(User::class, 'assignee_id'); }
    public function creator(): BelongsTo { return $this->belongsTo(User::class, 'created_by'); }
    public function messages(): HasMany { return $this->hasMany(TicketMessage::class)->orderBy('id'); }

    public function scopeActive(Builder $q): Builder { return $q->whereIn('status', self::ACTIVE); }

    public function scopeOverdue(Builder $q): Builder { return $q->active()->whereNotNull('due_at')->where('due_at', '<', now()); }

    public function isOverdue(): bool
    {
        return in_array($this->status, self::ACTIVE, true) && $this->due_at && $this->due_at->isPast();
    }
}
