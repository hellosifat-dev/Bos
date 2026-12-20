<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Account;
use App\Models\Expense;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Payment;
use App\Models\Product;
use App\Services\AccountingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

class ReportController extends Controller
{
    public function __construct(private AccountingService $accounting) {}

    private function range(Request $request): array
    {
        $data = $request->validate([
            'from' => 'nullable|date',
            'to'   => 'nullable|date|after_or_equal:from',
        ]);
        return [$data['from'] ?? now()->startOfMonth()->toDateString(), $data['to'] ?? now()->toDateString()];
    }

    /** Accounts of the given types with natural-sign balances for the period. */
    private function balances(array $types, ?string $from, ?string $to): Collection
    {
        $business = app('current_business');
        $this->accounting->ensureChart($business);
        $totals = $this->accounting->totals($business, $from, $to);

        return Account::whereIn('type', $types)->orderBy('code')->get()->map(function (Account $a) use ($totals) {
            $t = $totals->get($a->id);
            return [
                'id' => $a->id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'system_key' => $a->system_key,
                'debit' => round((float) ($t->debit ?? 0), 2), 'credit' => round((float) ($t->credit ?? 0), 2),
                'balance' => $this->accounting->balance($a, (float) ($t->debit ?? 0), (float) ($t->credit ?? 0)),
            ];
        });
    }

    public function profitLoss(Request $request): JsonResponse
    {
        [$from, $to] = $this->range($request);
        $income   = $this->balances(['income'], $from, $to)->filter(fn ($a) => $a['balance'] != 0)->values();
        $expenses = $this->balances(['expense'], $from, $to)->filter(fn ($a) => $a['balance'] != 0)->values();

        $revenue = round($income->sum('balance'), 2);
        $cogs    = round($expenses->where('system_key', 'cogs')->sum('balance'), 2);
        $opex    = round($expenses->where('system_key', '!=', 'cogs')->sum('balance'), 2);

        return response()->json(['success' => true, 'data' => [
            'from' => $from, 'to' => $to,
            'income' => $income, 'expenses' => $expenses,
            'total_income' => $revenue,
            'cost_of_sales' => $cogs,
            'gross_profit' => round($revenue - $cogs, 2),
            'operating_expenses' => $opex,
            'net_profit' => round($revenue - $cogs - $opex, 2),
        ]]);
    }

    public function balanceSheet(Request $request): JsonResponse
    {
        $asOf = $request->validate(['as_of' => 'nullable|date'])['as_of'] ?? now()->toDateString();

        $assets      = $this->balances(['asset'], null, $asOf)->filter(fn ($a) => $a['balance'] != 0)->values();
        $liabilities = $this->balances(['liability'], null, $asOf)->filter(fn ($a) => $a['balance'] != 0)->values();
        $equity      = $this->balances(['equity'], null, $asOf)->filter(fn ($a) => $a['balance'] != 0)->values();

        // Unclosed profit to date belongs to equity.
        $earnings = round($this->balances(['income'], null, $asOf)->sum('balance') - $this->balances(['expense'], null, $asOf)->sum('balance'), 2);

        $totalAssets = round($assets->sum('balance'), 2);
        $totalLiab   = round($liabilities->sum('balance'), 2);
        $totalEquity = round($equity->sum('balance') + $earnings, 2);

        return response()->json(['success' => true, 'data' => [
            'as_of' => $asOf,
            'assets' => $assets, 'liabilities' => $liabilities, 'equity' => $equity,
            'current_earnings' => $earnings,
            'total_assets' => $totalAssets, 'total_liabilities' => $totalLiab, 'total_equity' => $totalEquity,
            'balanced' => abs($totalAssets - $totalLiab - $totalEquity) < 0.01,
        ]]);
    }

    public function trialBalance(Request $request): JsonResponse
    {
        $asOf = $request->validate(['as_of' => 'nullable|date'])['as_of'] ?? now()->toDateString();
        $rows = $this->balances(['asset', 'liability', 'equity', 'income', 'expense'], null, $asOf)
            ->filter(fn ($a) => $a['debit'] != 0 || $a['credit'] != 0)
            ->map(function ($a) {
                $net = round($a['debit'] - $a['credit'], 2);
                return $a + ['debit_balance' => max($net, 0), 'credit_balance' => max(-$net, 0)];
            })->values();

        return response()->json(['success' => true, 'data' => [
            'as_of' => $asOf, 'accounts' => $rows,
            'total_debit' => round($rows->sum('debit_balance'), 2),
            'total_credit' => round($rows->sum('credit_balance'), 2),
        ]]);
    }

    public function sales(Request $request): JsonResponse
    {
        [$from, $to] = $this->range($request);

        $orders = Order::whereIn('status', ['completed', 'returned'])
            ->whereDate('completed_at', '>=', $from)->whereDate('completed_at', '<=', $to)
            ->get();

        $daily = $orders->groupBy(fn ($o) => $o->completed_at->toDateString())->map(fn ($g, $day) => [
            'date' => $day,
            'orders' => $g->count(),
            'gross' => round($g->sum(fn ($o) => (float) $o->total), 2),
            'returns' => round($g->sum(fn ($o) => (float) $o->returned_total), 2),
            'tax' => round($g->sum(fn ($o) => (float) $o->tax_total), 2),
            'discount' => round($g->sum(fn ($o) => (float) $o->discount_total), 2),
            'net' => round($g->sum(fn ($o) => $o->netTotal()), 2),
        ])->sortKeys()->values();

        $top = OrderItem::whereIn('order_id', $orders->pluck('id'))
            ->get()
            ->groupBy('product_id')
            ->map(fn ($g) => [
                'product_id' => $g->first()->product_id,
                'name' => $g->first()->name,
                'quantity' => round($g->sum(fn ($i) => (float) $i->quantity - (float) $i->returned_quantity), 3),
                'revenue' => round($g->sum(fn ($i) => (float) $i->line_total * ((float) $i->quantity - (float) $i->returned_quantity) / max((float) $i->quantity, 0.001)), 2),
            ])
            ->sortByDesc('revenue')->take(10)->values();

        $payments = Payment::whereDate('paid_at', '>=', $from)->whereDate('paid_at', '<=', $to)->get()
            ->groupBy('method')
            ->map(fn ($g, $method) => [
                'method' => $method,
                'amount' => round($g->sum(fn ($p) => $p->type === 'refund' ? -(float) $p->amount : (float) $p->amount), 2),
            ])->values();

        return response()->json(['success' => true, 'data' => [
            'from' => $from, 'to' => $to,
            'daily' => $daily,
            'totals' => [
                'orders' => $orders->count(),
                'gross' => round($orders->sum(fn ($o) => (float) $o->total), 2),
                'returns' => round($orders->sum(fn ($o) => (float) $o->returned_total), 2),
                'tax' => round($orders->sum(fn ($o) => (float) $o->tax_total), 2),
                'net' => round($orders->sum(fn ($o) => $o->netTotal()), 2),
                'average_order' => $orders->count() ? round($orders->sum(fn ($o) => $o->netTotal()) / $orders->count(), 2) : 0,
            ],
            'top_products' => $top,
            'payments' => $payments,
        ]]);
    }

    public function inventory(): JsonResponse
    {
        $products = Product::where('track_stock', true)->with('category:id,name')
            ->withSum('stocks as qty', 'quantity')->get();

        $byCategory = $products->groupBy(fn ($p) => $p->category?->name ?? 'Uncategorised')->map(fn ($g, $cat) => [
            'category' => $cat,
            'products' => $g->count(),
            'quantity' => round($g->sum(fn ($p) => (float) $p->qty), 3),
            'cost_value' => round($g->sum(fn ($p) => (float) $p->qty * (float) $p->cost_price), 2),
            'retail_value' => round($g->sum(fn ($p) => (float) $p->qty * (float) $p->sell_price), 2),
        ])->sortBy('category')->values();

        return response()->json(['success' => true, 'data' => [
            'by_category' => $byCategory,
            'total_cost_value' => round($byCategory->sum('cost_value'), 2),
            'total_retail_value' => round($byCategory->sum('retail_value'), 2),
            'low_stock' => $products->filter(fn ($p) => (float) $p->qty <= (float) $p->reorder_level)->count(),
        ]]);
    }

    public function expenses(Request $request): JsonResponse
    {
        [$from, $to] = $this->range($request);
        $rows = Expense::where('status', 'approved')->whereDate('date', '>=', $from)->whereDate('date', '<=', $to)
            ->with('account:id,code,name')->get()
            ->groupBy('account_id')
            ->map(fn ($g) => ['account' => $g->first()->account?->name, 'code' => $g->first()->account?->code, 'count' => $g->count(), 'amount' => round($g->sum(fn ($e) => (float) $e->amount), 2)])
            ->sortByDesc('amount')->values();

        return response()->json(['success' => true, 'data' => ['from' => $from, 'to' => $to, 'by_account' => $rows, 'total' => round($rows->sum('amount'), 2)]]);
    }

    /** What customers owe, split by how late it is (from the due date, or the sale date when there is none). */
    public function receivables(): JsonResponse
    {
        $today = now()->startOfDay();
        $rows = Order::with('customer:id,name,phone,credit_limit')->where('status', 'completed')
            ->whereRaw('total - returned_total - paid_total + refunded_total > 0.004')
            ->get()
            ->groupBy(fn ($o) => $o->customer_id ?? 0)
            ->map(function ($orders) use ($today) {
                $row = ['current' => 0.0, 'd1_30' => 0.0, 'd31_60' => 0.0, 'd61_90' => 0.0, 'd90_plus' => 0.0, 'total' => 0.0];
                foreach ($orders as $o) {
                    $due  = ($o->due_date ?? $o->completed_at ?? $o->created_at)->copy()->startOfDay();
                    $late = $due->lt($today) ? (int) $due->diffInDays($today) : 0;
                    $key  = match (true) { $late <= 0 => 'current', $late <= 30 => 'd1_30', $late <= 60 => 'd31_60', $late <= 90 => 'd61_90', default => 'd90_plus' };
                    $row[$key] += $o->balance_due;
                    $row['total'] += $o->balance_due;
                }
                $c = $orders->first()->customer;
                return array_map(fn ($v) => is_float($v) ? round($v, 2) : $v, $row) + [
                    'customer_id' => $c?->id, 'customer' => $c?->name ?? 'Walk-in customers', 'phone' => $c?->phone,
                    'credit_limit' => $c?->credit_limit, 'invoices' => $orders->count(),
                ];
            })->sortByDesc('total')->values();

        $totals = [];
        foreach (['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus', 'total'] as $k) {
            $totals[$k] = round((float) $rows->sum($k), 2);
        }
        return response()->json(['success' => true, 'data' => ['rows' => $rows, 'totals' => $totals]]);
    }

    /** Pipeline, wins and losses, and where leads come from. */
    public function crm(Request $request): JsonResponse
    {
        [$from, $to] = [$request->query('from', now()->startOfMonth()->toDateString()), $request->query('to', now()->toDateString())];
        $closed = \App\Models\Deal::whereIn('status', ['won', 'lost'])->whereBetween('closed_at', ["{$from} 00:00:00", "{$to} 23:59:59"])->get();
        $won = $closed->where('status', 'won');
        $leads = \App\Models\Lead::whereBetween('created_at', ["{$from} 00:00:00", "{$to} 23:59:59"])->get();

        return response()->json(['success' => true, 'data' => [
            'pipeline' => \App\Models\PipelineStage::where('kind', 'open')->orderBy('position')->withCount(['deals' => fn ($q) => $q->where('status', 'open')])
                ->withSum(['deals as value' => fn ($q) => $q->where('status', 'open')], 'value')->get(['id', 'name', 'probability']),
            'won' => ['count' => $won->count(), 'value' => round((float) $won->sum('value'), 2)],
            'lost' => ['count' => $closed->where('status', 'lost')->count(), 'value' => round((float) $closed->where('status', 'lost')->sum('value'), 2)],
            'win_rate' => $closed->count() ? round($won->count() * 100 / $closed->count(), 1) : null,
            'lost_reasons' => $closed->where('status', 'lost')->groupBy(fn ($d) => $d->lost_reason ?: 'No reason given')->map->count(),
            'leads' => [
                'total' => $leads->count(),
                'converted' => $leads->where('status', 'converted')->count(),
                'by_source' => $leads->groupBy(fn ($l) => $l->source ?: 'unknown')->map->count(),
            ],
            'quotations' => [
                'sent' => \App\Models\Quotation::whereBetween('quote_date', [$from, $to])->count(),
                'converted' => \App\Models\Quotation::whereBetween('quote_date', [$from, $to])->where('status', 'converted')->count(),
                'value_converted' => round((float) \App\Models\Quotation::whereBetween('quote_date', [$from, $to])->where('status', 'converted')->sum('total'), 2),
            ],
        ]]);
    }

    /** What we owe each supplier, split by how late it is. */
    public function payables(): JsonResponse
    {
        $today = now()->startOfDay();
        $buckets = ["current" => 0.0, "d1_30" => 0.0, "d31_60" => 0.0, "d61_90" => 0.0, "d90_plus" => 0.0];
        $rows = \App\Models\SupplierBill::with("supplier:id,name")->where("status", "!=", "paid")->get()
            ->groupBy("supplier_id")
            ->map(function ($bills) use ($today, $buckets) {
                $row = ["supplier_id" => $bills->first()->supplier_id, "supplier" => $bills->first()->supplier?->name] + $buckets;
                foreach ($bills as $b) {
                    $late = $b->due_date->lt($today) ? (int) $b->due_date->diffInDays($today) : 0;
                    $key = $late === 0 ? "current" : ($late <= 30 ? "d1_30" : ($late <= 60 ? "d31_60" : ($late <= 90 ? "d61_90" : "d90_plus")));
                    $row[$key] = round($row[$key] + $b->balance_due, 2);
                }
                $row["total"] = round(array_sum(array_intersect_key($row, $buckets)), 2);
                return $row;
            })
            ->filter(fn ($r) => abs($r["total"]) >= 0.01)
            ->sortByDesc("total")->values();

        $totals = collect(array_keys($buckets) + [5 => "total"])->mapWithKeys(fn ($k) => [$k => round($rows->sum($k), 2)]);

        return response()->json(["success" => true, "data" => ["rows" => $rows, "totals" => $totals]]);
    }

    /** Purchases in a period: received value by supplier and by product. */
    public function purchases(Request $request): JsonResponse
    {
        [$from, $to] = $this->range($request);
        $bills = \App\Models\SupplierBill::with("supplier:id,name")->whereNotNull("purchase_order_id")
            ->whereDate("bill_date", ">=", $from)->whereDate("bill_date", "<=", $to)->get();

        $bySupplier = $bills->groupBy("supplier_id")->map(fn ($g) => [
            "supplier" => $g->first()->supplier?->name,
            "bills" => $g->count(),
            "received" => round($g->sum(fn ($b) => (float) $b->total), 2),
            "returned" => round($g->sum(fn ($b) => (float) $b->returned_total), 2),
            "paid" => round($g->sum(fn ($b) => (float) $b->paid_total), 2),
        ])->sortByDesc("received")->values();

        $byProduct = \App\Models\StockMovement::with("product:id,name,sku")->where("type", "purchase")->where("quantity", ">", 0)
            ->whereDate("created_at", ">=", $from)->whereDate("created_at", "<=", $to)->get()
            ->groupBy("product_id")->map(fn ($g) => [
                "product" => $g->first()->product?->name,
                "sku" => $g->first()->product?->sku,
                "quantity" => round($g->sum(fn ($m) => (float) $m->quantity), 3),
                "value" => round($g->sum(fn ($m) => (float) $m->quantity * (float) $m->unit_cost), 2),
            ])->sortByDesc("value")->values();

        $orders = \App\Models\PurchaseOrder::whereDate("order_date", ">=", $from)->whereDate("order_date", "<=", $to)->get();

        return response()->json(["success" => true, "data" => [
            "from" => $from, "to" => $to,
            "by_supplier" => $bySupplier, "by_product" => $byProduct,
            "total_received" => round($bySupplier->sum("received"), 2),
            "total_returned" => round($bySupplier->sum("returned"), 2),
            "orders" => ["count" => $orders->count(), "open" => $orders->whereIn("status", ["pending", "approved", "partial"])->count(), "value" => round($orders->whereNotIn("status", ["rejected", "cancelled"])->sum(fn ($o) => (float) $o->total), 2)],
        ]]);
    }
}
