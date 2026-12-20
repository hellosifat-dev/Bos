<?php

namespace App\Services;

use App\Models\Attendance;
use App\Models\Business;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\PayrollRun;
use App\Models\Payslip;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class HrService
{
    public function __construct(private AccountingService $accounting) {}

    public function weekendDays(Business $business): array
    {
        return array_map('intval', $business->settings['weekend_days'] ?? config('bos.weekend_days', [0, 6]));
    }

    /** Working days between two dates (inclusive), excluding the weekend. */
    public function workingDays(Business $business, string $from, string $to): int
    {
        $weekend = $this->weekendDays($business);
        $count = 0;
        foreach (CarbonPeriod::create($from, $to) as $day) {
            if (!in_array($day->dayOfWeek, $weekend, true)) {
                $count++;
            }
        }
        return $count;
    }

    // ── Leave ───────────────────────────────────────────────────────────────

    public function requestLeave(Business $business, array $data): LeaveRequest
    {
        $days = $this->workingDays($business, $data['start_date'], $data['end_date']);
        if ($days < 1) {
            throw ValidationException::withMessages(['end_date' => ['The selected range contains no working days.']]);
        }

        $overlap = LeaveRequest::where('employee_id', $data['employee_id'])
            ->whereIn('status', ['pending', 'approved'])
            ->where('start_date', '<=', $data['end_date'])
            ->where('end_date', '>=', $data['start_date'])
            ->exists();
        if ($overlap) {
            throw ValidationException::withMessages(['start_date' => ['This overlaps an existing leave request.']]);
        }

        return LeaveRequest::create($data + ['days' => $days, 'status' => 'pending']);
    }

    public function review(LeaveRequest $leave, bool $approve, ?string $note = null): LeaveRequest
    {
        return DB::transaction(function () use ($leave, $approve, $note) {
            $leave = LeaveRequest::whereKey($leave->id)->lockForUpdate()->firstOrFail();
            if ($leave->status !== 'pending') {
                throw ValidationException::withMessages(['status' => ['This request has already been reviewed.']]);
            }

            $leave->update([
                'status'      => $approve ? 'approved' : 'rejected',
                'reviewed_by' => auth()->id(),
                'reviewed_at' => now(),
                'review_note' => $note,
            ]);

            if ($approve) {
                $weekend = $this->weekendDays($leave->business);
                foreach (CarbonPeriod::create($leave->start_date, $leave->end_date) as $day) {
                    if (in_array($day->dayOfWeek, $weekend, true)) {
                        continue;
                    }
                    Attendance::record(
                        $leave->employee_id,
                        $day->toDateString(),
                        ['status' => 'leave', 'note' => ucfirst($leave->type) . ' leave', 'recorded_by' => auth()->id()],
                    );
                }
            }

            return $leave;
        });
    }

    // ── Payroll ─────────────────────────────────────────────────────────────

    public function generatePayroll(Business $business, string $period): PayrollRun
    {
        $start = CarbonImmutable::createFromFormat('Y-m-d', "{$period}-01")->startOfDay();
        $end   = $start->endOfMonth();

        if (PayrollRun::where('period', $period)->exists()) {
            throw ValidationException::withMessages(['period' => ["Payroll for {$period} already exists."]]);
        }

        return DB::transaction(function () use ($business, $period, $start, $end) {
            $run = PayrollRun::create([
                'period'       => $period,
                'period_start' => $start->toDateString(),
                'period_end'   => $end->toDateString(),
                'working_days' => $this->workingDays($business, $start->toDateString(), $end->toDateString()),
                'status'       => 'draft',
                'created_by'   => auth()->id(),
            ]);

            $employees = Employee::where('status', '!=', 'inactive')
                ->whereDate('join_date', '<=', $end)
                ->where(fn ($q) => $q->whereNull('terminated_at')->orWhereDate('terminated_at', '>=', $start))
                ->orderBy('name')->get();

            foreach ($employees as $employee) {
                $this->buildPayslip($run, $employee);
            }

            $this->refreshTotals($run);

            return $run;
        });
    }

    private function buildPayslip(PayrollRun $run, Employee $employee): Payslip
    {
        $records = Attendance::where('employee_id', $employee->id)
            ->whereBetween('date', [$run->period_start->toDateString(), $run->period_end->toDateString()])
            ->get();

        $unpaidLeaveDays = (float) LeaveRequest::where('employee_id', $employee->id)
            ->where('status', 'approved')->where('type', 'unpaid')
            ->get()
            ->sum(fn ($l) => $this->overlapWorkingDays($run, $l->start_date->toDateString(), $l->end_date->toDateString()));

        $present = $records->whereIn('status', ['present', 'late'])->count() + 0.5 * $records->where('status', 'half_day')->count();
        $absent  = $records->where('status', 'absent')->count() + 0.5 * $records->where('status', 'half_day')->count();

        // Someone who joined or left during the month is paid for the working
        // days they were employed, not the whole month.
        $from     = max($run->period_start->toDateString(), $employee->join_date->toDateString());
        $to       = $employee->terminated_at ? min($run->period_end->toDateString(), $employee->terminated_at->toDateString()) : $run->period_end->toDateString();
        $eligible = $from > $to ? 0 : $this->workingDays($run->business, $from, $to);
        $share    = $run->working_days > 0 ? min($eligible / $run->working_days, 1) : 0;

        $slip = new Payslip([
            'employee_id'       => $employee->id,
            'working_days'      => $eligible,
            'present_days'      => $present,
            'absent_days'       => $absent,
            'unpaid_leave_days' => $unpaidLeaveDays,
            'basic'             => round((float) $employee->basic_salary * $share, 2),
            'allowances'        => round((float) $employee->allowances * $share, 2),
            'deductions'        => round((float) $employee->deductions * $share, 2),
            'bonus'             => 0,
            'note'              => $share < 1 ? "Prorated: {$eligible} of {$run->working_days} working days" : null,
        ]);

        // Sales commission not yet paid, up to the end of this period.
        $commission = \App\Models\CommissionEntry::where('employee_id', $employee->id)->whereNull('payroll_run_id')
            ->where('created_at', '<=', $run->period_end->copy()->endOfDay());
        $slip->commission = round(max((float) (clone $commission)->sum('amount'), 0), 2);
        $commission->update(['payroll_run_id' => $run->id]);

        $this->calculate($slip, $run);
        $run->payslips()->save($slip);

        return $slip;
    }

    private function overlapWorkingDays(PayrollRun $run, string $from, string $to): int
    {
        $from = max($from, $run->period_start->toDateString());
        $to   = min($to, $run->period_end->toDateString());
        return $from > $to ? 0 : $this->workingDays($run->business, $from, $to);
    }

    private function calculate(Payslip $slip, PayrollRun $run): void
    {
        // basic is already prorated to the days this employee could work.
        $days    = (float) ($slip->working_days ?? $run->working_days);
        $dayRate = $days > 0 ? (float) $slip->basic / $days : 0;
        $missed  = min((float) $slip->absent_days + (float) $slip->unpaid_leave_days, $days);

        $slip->absence_deduction = round($dayRate * $missed, 2);
        $slip->gross = round((float) $slip->basic + (float) $slip->allowances + (float) $slip->bonus + (float) $slip->commission, 2);
        $slip->net   = round(max((float) $slip->gross - (float) $slip->deductions - (float) $slip->absence_deduction, 0), 2);
    }

    public function updatePayslip(Payslip $slip, array $data): Payslip
    {
        $run = $slip->run;
        if ($run->status !== 'draft') {
            throw ValidationException::withMessages(['status' => ['Only draft payroll can be edited.']]);
        }
        $slip->fill($data);
        $this->calculate($slip, $run);
        $slip->save();
        $this->refreshTotals($run);

        return $slip;
    }

    public function refreshTotals(PayrollRun $run): void
    {
        $slips = $run->payslips()->get();
        $run->update([
            'total_gross'      => round($slips->sum(fn ($s) => (float) $s->gross), 2),
            'total_deductions' => round($slips->sum(fn ($s) => (float) $s->deductions + (float) $s->absence_deduction), 2),
            'total_net'        => round($slips->sum(fn ($s) => (float) $s->net), 2),
        ]);
    }

    /**
     * Maker-checker: whoever generated the run cannot approve it, unless they
     * own the business (a one-person shop still has to be able to pay).
     */
    public function approve(PayrollRun $run): PayrollRun
    {
        return DB::transaction(function () use ($run) {
            $run = PayrollRun::whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status !== 'draft') {
                throw ValidationException::withMessages(['status' => ['Payroll is not a draft.']]);
            }
            if ($run->created_by && (int) $run->created_by === (int) auth()->id() && !\App\Support\BusinessScope::isOwner(auth()->user(), $run->business)) {
                throw ValidationException::withMessages(['status' => ['Payroll must be approved by someone other than the person who generated it.']]);
            }
            $run->update(['status' => 'approved', 'approved_by' => auth()->id(), 'approved_at' => now()]);
            return $run;
        });
    }

    public function markPaid(PayrollRun $run): PayrollRun
    {
        return DB::transaction(function () use ($run) {
            // Lock and re-check so two clicks cannot post the payroll twice.
            $run = PayrollRun::whereKey($run->id)->lockForUpdate()->firstOrFail();
            if ($run->status !== 'approved') {
                throw ValidationException::withMessages(['status' => ['Approve the payroll before paying it.']]);
            }
            $run->update(['status' => 'paid', 'paid_at' => now()]);
            $this->accounting->recordPayroll($run);
            return $run;
        });
    }
}
