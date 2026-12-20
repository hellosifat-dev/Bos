<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\Task;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * One feed for the calendar page: meetings and events, holidays, approved
 * leave and the person's own task deadlines.
 */
class CalendarController extends Controller
{
    public function feed(Request $request, EventController $events): JsonResponse
    {
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from']);
        $from = $data['from'];
        $to = $data['to'];
        $user = $request->user();
        $items = [];

        $list = $events->visible($request)
            ->where('starts_at', '<=', $to . ' 23:59:59')->where('ends_at', '>=', $from . ' 00:00:00')
            ->orderBy('starts_at')->limit(500)->get();
        foreach ($list as $e) {
            $mine = $e->attendees->firstWhere('id', $user->id);
            $items[] = ['type' => 'event', 'id' => $e->id, 'title' => $e->title, 'kind' => $e->kind,
                'start' => $e->starts_at->toIso8601String(), 'end' => $e->ends_at->toIso8601String(), 'all_day' => $e->all_day,
                'location' => $e->location, 'description' => $e->description, 'project' => $e->project?->only(['id', 'name']),
                'created_by' => $e->created_by, 'creator' => $e->creator?->only(['id', 'first_name', 'last_name']),
                'attendees' => $e->attendees->map(fn ($a) => ['id' => $a->id, 'first_name' => $a->first_name, 'last_name' => $a->last_name, 'response' => $a->pivot->response])->values(),
                'my_response' => $mine?->pivot->response];
        }

        foreach (Holiday::whereBetween('date', [$from, $to])->orderBy('date')->get() as $h) {
            $items[] = ['type' => 'holiday', 'id' => $h->id, 'title' => $h->name, 'start' => $h->date->toDateString(), 'end' => $h->date->toDateString(), 'all_day' => true];
        }

        if (BusinessScope::can($user, 'leave.view')) {
            $own = Employee::where('user_id', $user->id)->pluck('id');
            $leave = LeaveRequest::with('employee:id,name')->where('status', 'approved')
                ->whereDate('start_date', '<=', $to)->whereDate('end_date', '>=', $from)
                ->when(!BusinessScope::can($user, 'leave.approve'), fn ($q) => $q->whereIn('employee_id', $own))
                ->limit(500)->get();
            foreach ($leave as $l) {
                $items[] = ['type' => 'leave', 'id' => $l->id, 'title' => ($l->employee?->name ?? 'Staff') . ' on leave', 'leave_type' => $l->type,
                    'start' => $l->start_date->toDateString(), 'end' => $l->end_date->toDateString(), 'all_day' => true];
            }
        }

        if (BusinessScope::can($user, 'tasks.view')) {
            $tasks = Task::with('project:id,name,color')->where('assignee_id', $user->id)->where('status', '!=', 'done')
                ->whereBetween('due_date', [$from, $to])->limit(300)->get();
            foreach ($tasks as $t) {
                $items[] = ['type' => 'task', 'id' => $t->id, 'title' => $t->title, 'priority' => $t->priority,
                    'project' => $t->project?->only(['id', 'name', 'color']), 'start' => $t->due_date->toDateString(), 'end' => $t->due_date->toDateString(), 'all_day' => true];
            }
        }

        return response()->json(['success' => true, 'data' => $items]);
    }
}
