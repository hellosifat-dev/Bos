<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Customer;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

class CustomerController extends CrudController
{
    protected string $model = Customer::class;
    protected string $module = 'customers';
    protected array $searchable = ['name', 'email', 'phone'];
    protected array $filters = ['status'];

    protected function query(Request $request): Builder
    {
        return parent::query($request)
            ->withCount(['orders' => fn ($q) => $q->where('status', '!=', 'cancelled')])
            ->withSum(['orders as total_spent' => fn ($q) => $q->whereIn('status', ['completed', 'returned'])], 'total')
            // Outstanding balance in the same query (it used to be one query per customer).
            ->withSum(['orders as balance_due' => fn ($q) => $q->where('status', 'completed')], \Illuminate\Support\Facades\DB::raw(
                'CASE WHEN (total - returned_total - paid_total + refunded_total) > 0 THEN (total - returned_total - paid_total + refunded_total) ELSE 0 END'
            ));
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'       => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'email'      => 'nullable|email|max:255',
            'phone'      => 'nullable|string|max:50',
            'address'    => 'nullable|string|max:255',
            'tax_number' => 'nullable|string|max:64',
            'notes'      => 'nullable|string',
            'status'     => 'in:active,inactive',
            'customer_group'     => 'nullable|string|max:64',
            'credit_limit'       => 'nullable|numeric|min:0',
            'payment_terms_days' => 'nullable|integer|min:0|max:365',
            'birthday'           => 'nullable|date',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (array_key_exists('payment_terms_days', $data)) {
            $data['payment_terms_days'] = (int) ($data['payment_terms_days'] ?? 0);
        }
        return $data;
    }

    /** Sales, payments and refunds in date order with a running balance, plus what is overdue. */
    public function statement(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $customer = $this->find($request, $id);
        $orders = $customer->orders()->whereIn('status', ['completed', 'returned'])->with('payments')->get();
        $lines = collect();
        foreach ($orders as $o) {
            $net = round((float) $o->total - (float) $o->returned_total, 2);
            $lines->push(['date' => ($o->completed_at ?? $o->created_at)->toDateTimeString(), 'kind' => 'sale', 'order_id' => $o->id,
                'description' => $o->number . ((float) $o->returned_total > 0 ? ' (after returns)' : ''), 'due_date' => $o->due_date?->toDateString(),
                'debit' => $net, 'credit' => 0]);
            foreach ($o->payments as $p) {
                $refund = $p->type === 'refund';
                $lines->push(['date' => $p->paid_at->toDateTimeString(), 'kind' => $p->type, 'order_id' => $o->id,
                    'description' => ($refund ? 'Refund on ' : 'Payment for ') . $o->number . " ({$p->method})", 'due_date' => null,
                    'debit' => $refund ? (float) $p->amount : 0, 'credit' => $refund ? 0 : (float) $p->amount]);
            }
        }
        $running = 0.0;
        $lines = $lines->sortBy('date')->values()->map(function ($l) use (&$running) {
            $running = round($running + $l['debit'] - $l['credit'], 2);
            return $l + ['balance' => $running];
        });
        $open = $orders->where('status', 'completed')->filter(fn ($o) => $o->balance_due > 0.004);

        return response()->json(['success' => true, 'data' => [
            'customer' => $this->present($customer),
            'lines' => $lines,
            'balance' => $running,
            'overdue' => round((float) $open->filter(fn ($o) => $o->due_date && $o->due_date->lt(now()->startOfDay()))->sum('balance_due'), 2),
            'open_invoices' => $open->values()->map(fn ($o) => ['id' => $o->id, 'number' => $o->number, 'due_date' => $o->due_date?->toDateString(), 'total' => (float) $o->total, 'balance_due' => $o->balance_due]),
            'available_credit' => $customer->credit_limit === null ? null : round((float) $customer->credit_limit - max($customer->outstanding(), 0), 2),
        ]]);
    }

    protected function present(Model $record): array
    {
        return ['balance_due' => round((float) ($record->balance_due ?? 0), 2)] + $record->toArray();
    }
}
