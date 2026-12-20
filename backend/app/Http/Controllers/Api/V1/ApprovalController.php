<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Expense;
use App\Models\LeaveRequest;
use App\Models\PayrollRun;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * One inbox for everything waiting on the signed-in user's decision.
 * Each item names the endpoints that approve or reject it.
 */
class ApprovalController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $apps = app(\App\Services\AppRegistry::class);
        $business = app('current_business');
        $can = fn (string $perm) => $apps->moduleEnabled($business, explode('.', $perm)[0]) && BusinessScope::can($user, $perm);
        $items = collect();

        if ($can('leave.approve')) {
            $own = \App\Models\Employee::where('user_id', $user->id)->pluck('id');
            LeaveRequest::with('employee:id,name')->where('status', 'pending')
                ->when(!BusinessScope::isOwner($user), fn ($q) => $q->whereNotIn('employee_id', $own))
                ->orderBy('start_date')->limit(100)->get()
                ->each(fn ($l) => $items->push([
                    'key'      => "leave-{$l->id}",
                    'type'     => 'leave',
                    'label'    => 'Leave',
                    'id'       => $l->id,
                    'title'    => ($l->employee?->name ?? 'Employee') . ' · ' . ucfirst($l->type) . ' leave',
                    'detail'   => "{$l->start_date->format('j M')} to {$l->end_date->format('j M')} ({$l->days} days)" . ($l->reason ? " · {$l->reason}" : ''),
                    'amount'   => null,
                    'date'     => $l->created_at,
                    'approve'  => "leave-requests/{$l->id}/approve",
                    'reject'   => $can('leave.reject') ? "leave-requests/{$l->id}/reject" : null,
                    'link'     => '/app/leave',
                ]));
        }

        if ($can('expenses.approve')) {
            Expense::with('account:id,name')->where('status', 'pending')
                ->when(!BusinessScope::isOwner($user), fn ($q) => $q->where('created_by', '!=', $user->id))
                ->orderBy('date')->limit(100)->get()
                ->each(fn ($e) => $items->push([
                    'key'      => "expense-{$e->id}",
                    'type'     => 'expense',
                    'label'    => 'Expense',
                    'id'       => $e->id,
                    'title'    => ($e->account?->name ?? 'Expense') . ($e->payee ? " · {$e->payee}" : ''),
                    'detail'   => trim(($e->date?->format('j M Y') ?? '') . ($e->description ? " · {$e->description}" : '')),
                    'amount'   => (float) $e->amount,
                    'date'     => $e->created_at,
                    'approve'  => "expenses/{$e->id}/approve",
                    'reject'   => $can('expenses.reject') ? "expenses/{$e->id}/reject" : null,
                    'link'     => '/app/expenses',
                ]));
        }

        if ($can('payroll.approve')) {
            PayrollRun::where('status', 'draft')->orderBy('period_start')->limit(20)->get()
                ->each(fn ($r) => $items->push([
                    'key'      => "payroll-{$r->id}",
                    'type'     => 'payroll',
                    'label'    => 'Payroll',
                    'id'       => $r->id,
                    'title'    => "Payroll {$r->period}",
                    'detail'   => 'Draft run waiting for approval.',
                    'amount'   => (float) $r->total_net,
                    'date'     => $r->created_at,
                    'approve'  => "payroll/{$r->id}/approve",
                    'reject'   => null,
                    'link'     => "/app/payroll/{$r->id}",
                ]));
        }

        if ($can('purchasing.approve')) {
            \App\Models\PurchaseOrder::with('supplier:id,name')->where('status', 'pending')
                ->when(!BusinessScope::isOwner($user), fn ($q) => $q->where('created_by', '!=', $user->id))
                ->orderBy('order_date')->limit(100)->get()
                ->each(fn ($o) => $items->push([
                    'key'      => "purchase-{$o->id}",
                    'type'     => 'purchase',
                    'label'    => 'Purchase order',
                    'id'       => $o->id,
                    'title'    => "{$o->number} · " . ($o->supplier?->name ?? 'Supplier'),
                    'detail'   => 'Ordered ' . $o->order_date->format('j M Y') . ($o->expected_date ? ', expected ' . $o->expected_date->format('j M') : ''),
                    'amount'   => (float) $o->total,
                    'date'     => $o->created_at,
                    'approve'  => "purchase-orders/{$o->id}/approve",
                    'reject'   => $can('purchasing.reject') ? "purchase-orders/{$o->id}/reject" : null,
                    'link'     => "/app/purchase-orders/{$o->id}",
                ]));
        }

        return response()->json(['success' => true, 'data' => $items->sortBy('date')->values(), 'meta' => ['total' => $items->count()]]);
    }
}
