<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Supplier;
use App\Models\SupplierBill;
use App\Models\SupplierPayment;
use App\Services\AccountingService;
use App\Services\AuditService;
use App\Services\PurchasingService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SupplierController extends CrudController
{
    protected string $model = Supplier::class;
    protected string $module = 'suppliers';
    protected array $searchable = ['name', 'code', 'contact_person', 'email', 'phone'];
    protected array $filters = ['status'];

    public function __construct(AuditService $audit, private PurchasingService $purchasing, private AccountingService $accounting)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)
            ->withCount(['purchaseOrders as open_orders_count' => fn ($q) => $q->whereIn('status', ['pending', 'approved', 'partial'])])
            ->withSum('bills as balance_due', DB::raw('total - returned_total - paid_total'));
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'               => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'code'               => ['nullable', 'string', 'max:32', $this->uniqueInBusiness('suppliers', 'code', $record)],
            'contact_person'     => 'nullable|string|max:255',
            'email'              => 'nullable|email|max:255',
            'phone'              => 'nullable|string|max:50',
            'address'            => 'nullable|string|max:255',
            'tax_number'         => 'nullable|string|max:64',
            'payment_terms_days' => 'nullable|integer|min:0|max:365',
            'opening_balance'    => $record ? 'prohibited' : 'nullable|numeric|min:0',
            'notes'              => 'nullable|string',
            'status'             => 'in:active,inactive',
        ];
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        // What we already owed on day one becomes a bill, so it ages and can be paid like any other.
        if ($record->wasRecentlyCreated && (float) ($data['opening_balance'] ?? 0) > 0) {
            $business = app('current_business');
            $this->purchasing->directBill($business, $record, [
                'account_id'  => $this->accounting->account($business, 'opening_equity')->id,
                'total'       => (float) $data['opening_balance'],
                'description' => 'Opening balance',
                'due_date'    => now()->toDateString(),
            ]);
        }
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->bills()->exists() || $record->purchaseOrders()->exists()
            ? 'This supplier has purchase orders or bills. Set it to inactive instead.'
            : null;
    }

    protected function present(Model $record): array
    {
        return ['balance_due' => round((float) ($record->balance_due ?? 0), 2)] + $record->toArray();
    }

    /** Every bill, return and payment with a running balance. */
    public function statement(string $id): JsonResponse
    {
        $supplier = Supplier::findOrFail($id);
        $lines = collect();

        foreach (SupplierBill::where('supplier_id', $supplier->id)->get() as $b) {
            $lines->push(['date' => $b->bill_date->toDateString(), 'at' => $b->created_at, 'type' => 'bill', 'reference' => $b->number,
                'description' => $b->description ?? 'Bill', 'debit' => 0.0, 'credit' => (float) $b->total, 'bill_id' => $b->id]);
            if ((float) $b->returned_total > 0) {
                $lines->push(['date' => $b->updated_at->toDateString(), 'at' => $b->updated_at, 'type' => 'return', 'reference' => $b->number,
                    'description' => 'Goods returned', 'debit' => (float) $b->returned_total, 'credit' => 0.0, 'bill_id' => $b->id]);
            }
        }
        foreach (SupplierPayment::with('bill:id,number')->where('supplier_id', $supplier->id)->get() as $p) {
            $lines->push(['date' => $p->paid_at->toDateString(), 'at' => $p->paid_at, 'type' => 'payment', 'reference' => $p->bill?->number,
                'description' => 'Payment (' . $p->method . ')' . ($p->reference ? " {$p->reference}" : ''), 'debit' => (float) $p->amount, 'credit' => 0.0, 'bill_id' => $p->supplier_bill_id]);
        }

        $balance = 0.0;
        $rows = $lines->sortBy([['date', 'asc'], ['at', 'asc']])->values()->map(function ($l) use (&$balance) {
            $balance = round($balance + $l['credit'] - $l['debit'], 2);
            unset($l['at']);
            return $l + ['balance' => $balance];
        });

        return response()->json(['success' => true, 'data' => [
            'supplier' => $supplier,
            'lines'    => $rows,
            'balance'  => $balance,
        ]]);
    }
}
