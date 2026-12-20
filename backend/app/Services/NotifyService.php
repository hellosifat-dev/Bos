<?php

namespace App\Services;

use App\Models\Business;
use App\Models\User;
use App\Notifications\BosNotification;

/** Sends in-app notifications to people in a business. */
class NotifyService
{
    public function __construct(private PermissionService $permissions) {}

    /** Notify one user. */
    public function user(?User $user, Business $business, string $title, ?string $body = null, ?string $link = null, string $kind = 'info'): void
    {
        if ($user) {
            $user->notify(new BosNotification($business->id, $title, $body, $link, $kind));
        }
    }

    /** Notify everyone in the business who holds a permission, except the person who caused it. */
    public function permission(Business $business, string $permission, string $title, ?string $body = null, ?string $link = null, ?int $exceptUserId = null, string $kind = 'info'): void
    {
        foreach ($this->holders($business, $permission) as $user) {
            if ($user->id !== $exceptUserId) {
                $this->user($user, $business, $title, $body, $link, $kind);
            }
        }
    }

    /** Users of the business (owner and role holders) who hold a permission. */
    public function holders(Business $business, string $permission)
    {
        $ids = \App\Models\UserRole::where('business_id', $business->id)->pluck('user_id')
            ->push($business->owner_id)->filter()->unique();

        return User::whereIn('id', $ids)->where('status', 'active')->get()
            ->filter(fn (User $u) => $this->permissions->userCan($u, $permission, $business->id))
            ->values();
    }
}
