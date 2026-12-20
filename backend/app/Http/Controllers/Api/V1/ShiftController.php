<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Employee;
use App\Models\Holiday;
use App\Models\Shift;
use App\Models\ShiftAssignment;
use Carbon\CarbonPeriod;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Shift types and the weekly roster (who works which shift on which day). */
class ShiftController extends CrudController
{
    protected string $model = Shift::class;
    protected string $module = 'shifts';
    protected string $orderBy = 'start_time';

    protected function rules(Request $request, ?Model $record = null): array
    {
        $time = ['regex:/^([01]\d|2[0-3]):[0-5]\d$/'];
        return [
            'name'          => [$record ? 'sometimes' : 'required', 'string', 'max:64'],
            'start_time'    => array_merge([$record ? 'sometimes' : 'required'], $time),
            'end_time'      => array_merge([$record ? 'sometimes' : 'required'], $time),
            'break_minutes' => 'nullable|integer|min:0|max:240',
            'color'         => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/'],
        ];
    }

    protected function beforeDelete(Model $record): ?string
    {
        return ShiftAssignment::where('shift_id', $record->id)->whereDate('date', '>=', now()->toDateString())->exists()
            ? 'People are rostered on this shift. Change the roster first.' : null;
    }

    public function roster(Request $request): JsonResponse
    {
        $data = $request->validate([
            'from'          => 'required|date',
            'to'            => 'required|date|after_or_equal:from|before_or_equal:' . now()->parse($request->input('from', 'today'))->addDays(41)->toDateString(),
            'department_id' => 'nullable|integer',
            'branch_id'     => 'nullable|integer',
        ]);

        $employees = Employee::with('department:id,name')->where('status', 'active')
            ->when($data['department_id'] ?? null, fn ($q, $d) => $q->where('department_id', $d))
            ->when($data['branch_id'] ?? null, fn ($q, $b) => $q->where('branch_id', $b))
            ->orderBy('name')->get(['id', 'name', 'employee_code', 'department_id', 'user_id']);

        $assignments = ShiftAssignment::whereBetween('date', [$data['from'], $data['to']])->whereIn('employee_id', $employees->pluck('id'))
            ->get(['id', 'employee_id', 'shift_id', 'date'])->map(fn ($a) => ['employee_id' => $a->employee_id, 'shift_id' => $a->shift_id, 'date' => $a->date->toDateString()]);

        return response()->json(['success' => true, 'data' => [
            'days'        => collect(CarbonPeriod::create($data['from'], $data['to']))->map->toDateString()->values(),
            'shifts'      => Shift::orderBy('start_time')->get(),
            'employees'   => $employees,
            'assignments' => $assignments->values(),
            'holidays'    => Holiday::whereBetween('date', [$data['from'], $data['to']])->get(['name', 'date'])->map(fn ($h) => ['name' => $h->name, 'date' => $h->date->toDateString()]),
        ]]);
    }

    /** Save roster cells. shift_id null clears the day. */
    public function saveRoster(Request $request): JsonResponse
    {
        $business = app('current_business');
        $data = $request->validate([
            'cells'               => 'required|array|max:2000',
            'cells.*.employee_id' => ['required', $this->inBusiness('employees')],
            'cells.*.date'        => 'required|date',
            'cells.*.shift_id'    => ['nullable', $this->inBusiness('shifts')],
        ]);

        DB::transaction(function () use ($data, $business) {
            foreach ($data['cells'] as $cell) {
                $where = ['employee_id' => $cell['employee_id'], 'date' => substr($cell['date'], 0, 10)];
                if (empty($cell['shift_id'])) {
                    ShiftAssignment::where($where)->delete();
                } else {
                    ShiftAssignment::updateOrCreate($where, ['shift_id' => $cell['shift_id'], 'tenant_id' => $business->tenant_id, 'business_id' => $business->id]);
                }
            }
        });
        $this->audit->record('roster', $this->module, null, null, ['cells' => count($data['cells'])]);

        return response()->json(['success' => true, 'message' => 'Roster saved.']);
    }

    /** Copy one week's roster onto the next week. */
    public function copyWeek(Request $request): JsonResponse
    {
        $data = $request->validate(['from' => 'required|date']);
        $business = app('current_business');
        $start = now()->parse($data['from'])->startOfDay();
        $rows = ShiftAssignment::whereBetween('date', [$start->toDateString(), $start->copy()->addDays(6)->toDateString()])->get();
        $holidays = Holiday::whereBetween('date', [$start->copy()->addDays(7)->toDateString(), $start->copy()->addDays(13)->toDateString()])->pluck('date')->map->toDateString()->all();

        $n = 0;
        DB::transaction(function () use ($rows, $holidays, $business, &$n) {
            foreach ($rows as $r) {
                $date = $r->date->copy()->addDays(7)->toDateString();
                if (in_array($date, $holidays, true)) {
                    continue;
                }
                ShiftAssignment::updateOrCreate(['employee_id' => $r->employee_id, 'date' => $date],
                    ['shift_id' => $r->shift_id, 'tenant_id' => $business->tenant_id, 'business_id' => $business->id]);
                $n++;
            }
        });

        return response()->json(['success' => true, 'message' => "Copied {$n} shifts to the next week."]);
    }
}
