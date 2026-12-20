<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\CommissionEntry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CommissionController extends Controller
{
    /** Per salesperson: earned, waiting for payroll, and already in a payroll run. */
    public function summary(Request $request): JsonResponse
    {
        $from = $request->query('from', now()->startOfMonth()->toDateString());
        $to   = $request->query('to', now()->toDateString());

        $rows = CommissionEntry::with('employee:id,name,employee_code')
            ->get()
            ->groupBy('employee_id')
            ->map(function ($entries) use ($from, $to) {
                $inRange = $entries->filter(fn ($e) => $e->created_at->toDateString() >= $from && $e->created_at->toDateString() <= $to);
                return [
                    'employee'   => $entries->first()->employee,
                    'sales'      => round((float) $inRange->sum('base'), 2),
                    'earned'     => round((float) $inRange->sum('amount'), 2),
                    'pending'    => round((float) $entries->whereNull('payroll_run_id')->sum('amount'), 2),
                    'in_payroll' => round((float) $entries->whereNotNull('payroll_run_id')->sum('amount'), 2),
                ];
            })->sortByDesc('earned')->values();

        return response()->json(['success' => true, 'data' => [
            'rows' => $rows,
            'totals' => ['sales' => round($rows->sum('sales'), 2), 'earned' => round($rows->sum('earned'), 2), 'pending' => round($rows->sum('pending'), 2)],
        ]]);
    }

    public function entries(Request $request): JsonResponse
    {
        $page = CommissionEntry::with(['employee:id,name', 'order:id,number', 'payrollRun:id,period,status'])
            ->when($request->query('employee_id'), fn ($q, $v) => $q->where('employee_id', $v))
            ->when($request->query('state') === 'pending', fn ($q) => $q->whereNull('payroll_run_id'))
            ->orderByDesc('id')
            ->paginate(min((int) $request->query('per_page', 25), 100));

        return response()->json(['success' => true, 'data' => $page->items(), 'meta' => [
            'current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total(),
        ]]);
    }
}
