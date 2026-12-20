<?php

namespace App\Services;

use App\Models\Business;
use App\Models\Ticket;
use App\Models\TicketCategory;
use App\Models\TicketMessage;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Support desk rules: numbering, the answer-by time (SLA), the history of
 * changes on a ticket, and who hears about what.
 */
class SupportService
{
    public function __construct(private NotifyService $notify) {}

    /** Hours to resolve, by priority: the business's own numbers over the defaults. */
    public function slaHours(Business $business): array
    {
        $own = (array) (($business->settings ?? [])['support']['sla_hours'] ?? []);
        $hours = [];
        foreach (Ticket::SLA_HOURS as $priority => $default) {
            $hours[$priority] = max(1, (int) ($own[$priority] ?? $default));
        }
        return $hours;
    }

    public function saveSlaHours(Business $business, array $hours): array
    {
        $settings = $business->settings ?? [];
        $settings['support'] = array_merge((array) ($settings['support'] ?? []), ['sla_hours' => array_map('intval', $hours)]);
        $business->update(['settings' => $settings]);
        return $this->slaHours($business->fresh());
    }

    /** When a ticket opened at $from must be resolved by. */
    public function dueAt(Business $business, string $priority, ?TicketCategory $category, Carbon $from): Carbon
    {
        $hours = $category?->sla_hours ?: ($this->slaHours($business)[$priority] ?? 24);
        return $from->copy()->addHours($hours);
    }

    public function open(Business $business, array $data, User $by): Ticket
    {
        return DB::transaction(function () use ($business, $data, $by) {
            Business::whereKey($business->id)->lockForUpdate()->first();
            $sequence = (int) Ticket::withoutGlobalScopes()->withTrashed()->where('business_id', $business->id)->max('sequence') + 1;

            $category = !empty($data['category_id']) ? TicketCategory::find($data['category_id']) : null;
            $data['priority'] ??= 'normal';
            $data['assignee_id'] ??= $category?->default_assignee_id;

            $ticket = Ticket::create($data + [
                'sequence'         => $sequence,
                'number'           => sprintf('TKT-%05d', $sequence),
                'status'           => 'open',
                'created_by'       => $by->id,
                'due_at'           => $this->dueAt($business, $data['priority'], $category, now()),
                'last_activity_at' => now(),
            ]);

            $this->event($ticket, $by, $ticket->kind === 'internal' ? 'Raised the request.' : 'Opened the ticket.');

            if ($ticket->assignee_id && $ticket->assignee_id !== $by->id) {
                $this->tellAssignee($ticket, $by);
            } elseif (!$ticket->assignee_id) {
                $this->notify->permission($business, 'support.edit', "New ticket {$ticket->number}: {$ticket->subject}",
                    'No one has picked it up yet.', "/app/support/{$ticket->id}", $by->id);
            }
            return $ticket;
        });
    }

    /**
     * A reply to the customer or requester, or an internal note for the team.
     * $asRequester: written by the staff member who raised the request.
     */
    public function message(Ticket $ticket, User $by, string $body, bool $note = false, bool $asRequester = false): TicketMessage
    {
        return DB::transaction(function () use ($ticket, $by, $body, $note, $asRequester) {
            $message = TicketMessage::create(['ticket_id' => $ticket->id, 'user_id' => $by->id, 'kind' => $note ? 'note' : 'reply', 'body' => $body]);

            $changes = ['last_activity_at' => now()];
            if (!$note && !$asRequester && !$ticket->first_response_at) {
                $changes['first_response_at'] = now();
            }
            // The other side answered: the ticket needs the team again.
            if ($asRequester && in_array($ticket->status, ['pending', 'resolved'], true)) {
                $changes += ['status' => 'open', 'resolved_at' => null];
            }
            $ticket->update($changes);
            if (isset($changes['status'])) {
                $this->event($ticket, $by, 'Reopened by the reply.');
            }

            $business = $ticket->business;
            $short = mb_strimwidth($body, 0, 140, '…');
            if ($asRequester) {
                $title = "{$by->name} replied on {$ticket->number}";
                $ticket->assignee_id
                    ? $this->notify->user(User::find($ticket->assignee_id), $business, $title, $short, "/app/support/{$ticket->id}")
                    : $this->notify->permission($business, 'support.edit', $title, $short, "/app/support/{$ticket->id}", $by->id);
            } elseif (!$note && $ticket->requester_id && $ticket->requester_id !== $by->id) {
                $this->notify->user(User::find($ticket->requester_id), $business, "Reply on your request {$ticket->number}", $short, "/app/my-requests/{$ticket->id}");
            } elseif ($note && $ticket->assignee_id && $ticket->assignee_id !== $by->id) {
                $this->notify->user(User::find($ticket->assignee_id), $business, "{$by->name} left a note on {$ticket->number}", $short, "/app/support/{$ticket->id}");
            }
            return $message;
        });
    }

    /** Status, priority, category or assignee changes, each written into the ticket's history. */
    public function change(Ticket $ticket, array $data, User $by): Ticket
    {
        return DB::transaction(function () use ($ticket, $data, $by) {
            $before = $ticket->only(['status', 'priority', 'category_id', 'assignee_id']);
            $ticket->fill($data);

            if ($ticket->isDirty('priority') || $ticket->isDirty('category_id')) {
                $ticket->due_at = $this->dueAt($ticket->business, $ticket->priority, $ticket->category_id ? TicketCategory::find($ticket->category_id) : null,
                    $ticket->created_at);
            }
            if ($ticket->isDirty('status')) {
                if ($ticket->status === 'resolved') {
                    $ticket->resolved_at = now();
                    $ticket->closed_at = null;
                } elseif ($ticket->status === 'closed') {
                    $ticket->resolved_at ??= now();
                    $ticket->closed_at = now();
                } else {
                    $ticket->resolved_at = null;
                    $ticket->closed_at = null;
                }
            }
            $ticket->last_activity_at = now();
            $ticket->save();

            $labels = ['open' => 'Open', 'pending' => 'Waiting on customer', 'resolved' => 'Resolved', 'closed' => 'Closed'];
            if ($before['status'] !== $ticket->status) {
                $this->event($ticket, $by, 'Status: ' . ($labels[$ticket->status] ?? $ticket->status) . '.');
            }
            if ($before['priority'] !== $ticket->priority) {
                $this->event($ticket, $by, "Priority: {$ticket->priority}. Answer by " . $ticket->due_at?->timezone($ticket->business->timezone ?: config('app.timezone'))->format('M j, g:i A') . '.');
            }
            if ($before['category_id'] !== $ticket->category_id) {
                $this->event($ticket, $by, 'Category: ' . ($ticket->category?->name ?? 'none') . '.');
            }
            if ($before['assignee_id'] !== $ticket->assignee_id) {
                $name = $ticket->assignee_id ? User::find($ticket->assignee_id)?->name : null;
                $this->event($ticket, $by, match (true) {
                    $ticket->assignee_id === $by->id => 'Took the ticket.',
                    (bool) $name => "Given to {$name}.",
                    default => 'Left unassigned.',
                });
                if ($ticket->assignee_id && $ticket->assignee_id !== $by->id) {
                    $this->tellAssignee($ticket, $by);
                }
            }
            if ($before['status'] !== $ticket->status && $ticket->status === 'resolved' && $ticket->requester_id && $ticket->requester_id !== $by->id) {
                $this->notify->user(User::find($ticket->requester_id), $ticket->business, "Your request {$ticket->number} is resolved",
                    'Reply to it if something is still wrong.', "/app/my-requests/{$ticket->id}", 'success');
            }
            return $ticket;
        });
    }

    private function event(Ticket $ticket, User $by, string $text): void
    {
        TicketMessage::create(['ticket_id' => $ticket->id, 'user_id' => $by->id, 'kind' => 'event', 'body' => $text]);
    }

    private function tellAssignee(Ticket $ticket, User $by): void
    {
        $due = $ticket->due_at?->timezone($ticket->business->timezone ?: config('app.timezone'))->format('M j, g:i A');
        $this->notify->user(User::find($ticket->assignee_id), $ticket->business, "Ticket for you: {$ticket->number}",
            "{$by->name} gave you \"{$ticket->subject}\". Answer by {$due}.", "/app/support/{$ticket->id}");
    }
}
