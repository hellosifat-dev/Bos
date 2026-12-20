<?php

namespace App\Services;

use App\Models\Asset;
use App\Models\AssetAssignment;
use App\Models\AssetMaintenance;
use App\Models\Business;
use App\Models\DepreciationRun;
use App\Models\Employee;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Office assets: buying (on the books), handing to staff and back, repairs,
 * straight-line depreciation each month and retiring.
 */
class AssetService
{
    public function __construct(private AccountingService $accounting) {}

    /** Where the money for a purchase or repair came from → the account to credit. */
    private const SOURCES = ['cash' => 'cash', 'bank' => 'bank', 'payable' => 'payable', 'opening' => 'opening_equity'];

    public function create(Business $business, array $data, ?string $paidFrom): Asset
    {
        return DB::transaction(function () use ($business, $data, $paidFrom) {
            Business::whereKey($business->id)->lockForUpdate()->first();
            $sequence = (int) Asset::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;

            $asset = Asset::create($data + [
                'sequence'    => $sequence,
                'tag'         => $data['tag'] ?? sprintf('AST-%04d', $sequence),
                'status'      => 'in_store',
                'capitalized' => $paidFrom !== null && $paidFrom !== 'none',
            ]);

            if ($asset->capitalized && (float) $asset->cost > 0) {
                $this->accounting->post($business, $asset->purchase_date->toDateString(), "Bought {$asset->name} ({$asset->tag})", [
                    ['account' => $this->accounting->account($business, 'fixed_assets'), 'debit' => $asset->cost],
                    ['account' => $this->accounting->account($business, self::SOURCES[$paidFrom]), 'credit' => $asset->cost],
                ], $asset, $asset->tag);
            }
            return $asset;
        });
    }

    public function assign(Asset $asset, Employee $employee, string $date, ?string $condition, int $by): Asset
    {
        if ($asset->status === 'retired') {
            throw ValidationException::withMessages(['asset' => ['This asset is retired.']]);
        }
        if ($asset->status === 'assigned') {
            throw ValidationException::withMessages(['asset' => ['Take it back from ' . ($asset->employee?->name ?? 'its holder') . ' first.']]);
        }
        return DB::transaction(function () use ($asset, $employee, $date, $condition, $by) {
            AssetAssignment::create(['asset_id' => $asset->id, 'employee_id' => $employee->id, 'assigned_at' => $date, 'condition_out' => $condition, 'by' => $by]);
            $asset->update(['status' => 'assigned', 'employee_id' => $employee->id]);
            return $asset;
        });
    }

    public function takeBack(Asset $asset, string $date, ?string $condition, string $status, int $by): Asset
    {
        if ($asset->status !== 'assigned') {
            throw ValidationException::withMessages(['asset' => ['This asset is not with anyone.']]);
        }
        return DB::transaction(function () use ($asset, $date, $condition, $status) {
            AssetAssignment::where('asset_id', $asset->id)->whereNull('returned_at')->latest('id')->first()
                ?->update(['returned_at' => $date, 'condition_in' => $condition]);
            $asset->update(['status' => $status, 'employee_id' => null]);
            return $asset;
        });
    }

    public function maintenance(Business $business, Asset $asset, array $data, ?string $paidFrom, int $by): AssetMaintenance
    {
        return DB::transaction(function () use ($business, $asset, $data, $paidFrom, $by) {
            $entry = null;
            if ((float) ($data['cost'] ?? 0) > 0 && $paidFrom && $paidFrom !== 'none') {
                $entry = $this->accounting->post($business, $data['date'], "Repair of {$asset->name} ({$asset->tag}): {$data['description']}", [
                    ['account' => $this->accounting->account($business, 'general_expense'), 'debit' => $data['cost']],
                    ['account' => $this->accounting->account($business, self::SOURCES[$paidFrom]), 'credit' => $data['cost']],
                ], $asset, $asset->tag);
            }
            return AssetMaintenance::create($data + ['asset_id' => $asset->id, 'journal_entry_id' => $entry?->id, 'by' => $by]);
        });
    }

    /** Write the asset off. If it is on the books, its remaining value becomes a loss. */
    public function retire(Business $business, Asset $asset, string $date): Asset
    {
        if ($asset->status === 'assigned') {
            throw ValidationException::withMessages(['asset' => ['Take it back from ' . ($asset->employee?->name ?? 'its holder') . ' first.']]);
        }
        if ($asset->status === 'retired') {
            throw ValidationException::withMessages(['asset' => ['This asset is already retired.']]);
        }
        return DB::transaction(function () use ($business, $asset, $date) {
            if ($asset->capitalized) {
                $acc = (float) $asset->accumulated_depreciation;
                $loss = round((float) $asset->cost - $acc, 2);
                $this->accounting->post($business, $date, "Retired {$asset->name} ({$asset->tag})", [
                    ['account' => $this->accounting->account($business, 'accumulated_depreciation'), 'debit' => $acc],
                    ['account' => $this->accounting->account($business, 'general_expense'), 'debit' => max($loss, 0)],
                    ['account' => $this->accounting->account($business, 'fixed_assets'), 'credit' => $asset->cost],
                ], $asset, $asset->tag);
            }
            $asset->update(['status' => 'retired', 'retired_at' => $date]);
            return $asset;
        });
    }

    /** Assets and amounts that a run for this month would depreciate. */
    public function preview(string $period): array
    {
        $end = Carbon::createFromFormat('Y-m', $period)->endOfMonth()->toDateString();
        $lines = Asset::where('status', '!=', 'retired')->whereDate('purchase_date', '<=', $end)
            ->where(fn ($q) => $q->whereNull('last_depreciated_period')->orWhere('last_depreciated_period', '<', $period))
            ->orderBy('sequence')->get()
            ->map(fn (Asset $a) => ['asset' => $a->only(['id', 'tag', 'name', 'category', 'cost', 'book_value']), 'amount' => $a->monthly_depreciation])
            ->filter(fn ($l) => $l['amount'] > 0)->values();

        return ['period' => $period, 'lines' => $lines, 'total' => round($lines->sum('amount'), 2)];
    }

    public function run(Business $business, string $period, int $by): DepreciationRun
    {
        if ($period > now()->format('Y-m')) {
            throw ValidationException::withMessages(['period' => ['You cannot depreciate a month that has not started.']]);
        }
        if (DepreciationRun::where('period', $period)->exists()) {
            throw ValidationException::withMessages(['period' => ["Depreciation for {$period} is already done."]]);
        }

        return DB::transaction(function () use ($business, $period, $by) {
            $preview = $this->preview($period);
            $date = Carbon::createFromFormat('Y-m', $period)->endOfMonth()->toDateString();

            $entry = $preview['total'] > 0 ? $this->accounting->post($business, $date, "Depreciation for {$period}", [
                ['account' => $this->accounting->account($business, 'depreciation'), 'debit' => $preview['total']],
                ['account' => $this->accounting->account($business, 'accumulated_depreciation'), 'credit' => $preview['total']],
            ], null, "DEP-{$period}") : null;

            foreach ($preview['lines'] as $line) {
                Asset::whereKey($line['asset']['id'])->update([
                    'accumulated_depreciation' => DB::raw('accumulated_depreciation + ' . (float) $line['amount']),
                    'last_depreciated_period'  => $period,
                ]);
            }

            return DepreciationRun::create([
                'period' => $period, 'total' => $preview['total'], 'assets_count' => count($preview['lines']),
                'journal_entry_id' => $entry?->id, 'created_by' => $by,
            ]);
        });
    }
}
