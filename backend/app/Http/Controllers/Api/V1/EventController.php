<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Event;
use App\Models\User;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Meetings and events on the shared calendar. */
class EventController extends CrudController
{
    protected string $model = Event::class;
    protected string $module = 'calendar';
    protected array $searchable = ['title', 'location'];
    protected array $filters = ['kind', 'project_id'];
    protected string $orderBy = 'starts_at';

    public function __construct(AuditService $audit, private NotifyService $notify)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        $user = $request->user();
        return parent::query($request)
            ->with(['creator:id,first_name,last_name', 'attendees:id,first_name,last_name', 'project:id,name'])
            ->when(!BusinessScope::can($user, 'calendar.manage'), fn ($q) => $q->where(fn ($w) => $w
                ->where('created_by', $user->id)->orWhereHas('attendees', fn ($a) => $a->where('users.id', $user->id))
                ->orWhereDoesntHave('attendees')));   // an event with no attendees is for everyone
    }

    /** Events this person may see (used by the calendar feed). */
    public function visible(Request $request): Builder
    {
        return $this->query($request);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'title'          => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'description'    => 'nullable|string|max:5000',
            'kind'           => 'in:meeting,event,reminder',
            'starts_at'      => [$record ? 'sometimes' : 'required', 'date'],
            'ends_at'        => [$record ? 'sometimes' : 'required', 'date', 'after_or_equal:starts_at'],
            'all_day'        => 'boolean',
            'location'       => 'nullable|string|max:255',
            'project_id'     => ['nullable', $this->inBusiness('projects')],
            'attendee_ids'   => 'sometimes|array|max:200',
            'attendee_ids.*' => [BusinessScope::member()],
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if ($record && $record->created_by !== $request->user()->id && !BusinessScope::can($request->user(), 'calendar.manage')) {
            abort(403, 'Only the person who made this event can change it.');
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
        }
        unset($data['attendee_ids']);
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        if (!$request->has('attendee_ids')) {
            return;
        }
        $ids = array_unique(array_map('intval', (array) $request->input('attendee_ids', [])));
        $before = $record->attendees()->pluck('users.id')->all();
        $record->attendees()->syncWithoutDetaching(array_fill_keys($ids, []));
        $record->attendees()->detach(array_diff($before, $ids));

        $me = $request->user();
        foreach (User::whereIn('id', array_diff($ids, $before, [$me->id]))->get() as $user) {
            $when = $record->all_day ? $record->starts_at->format('D, M j') : $record->starts_at->format('D, M j \a\t g:i A');
            $this->notify->user($user, app('current_business'), "Invitation: {$record->title}",
                "{$me->name} invited you. {$when}" . ($record->location ? " · {$record->location}" : ''), '/app/calendar');
        }
    }

    protected function beforeDelete(Model $record): ?string
    {
        $user = request()->user();
        return $record->created_by !== $user->id && !BusinessScope::can($user, 'calendar.manage')
            ? 'Only the person who made this event can delete it.' : null;
    }

    public function respond(Request $request, string $id): JsonResponse
    {
        $event = $this->find($request, $id);
        $data = $request->validate(['response' => 'required|in:yes,no']);
        abort_unless($event->attendees()->where('users.id', $request->user()->id)->exists(), 422, 'You are not invited to this event.');
        $event->attendees()->updateExistingPivot($request->user()->id, ['response' => $data['response']]);
        return response()->json(['success' => true, 'data' => $this->present($this->find($request, $id))]);
    }
}
