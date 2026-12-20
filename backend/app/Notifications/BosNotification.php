<?php

namespace App\Notifications;

use App\Notifications\Channels\BusinessDatabaseChannel;
use Illuminate\Notifications\Notification;

/**
 * An in-app notification: shown under the bell in the header.
 * `link` is an app path such as /app/approvals.
 */
class BosNotification extends Notification
{
    public function __construct(
        public int $businessId,
        public string $title,
        public ?string $body = null,
        public ?string $link = null,
        public string $kind = 'info',
    ) {}

    public function via($notifiable): array
    {
        return [BusinessDatabaseChannel::class];
    }

    public function toArray($notifiable): array
    {
        return ['title' => $this->title, 'body' => $this->body, 'link' => $this->link, 'kind' => $this->kind];
    }
}
