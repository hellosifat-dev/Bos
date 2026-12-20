<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Expense;
use App\Services\AccountingService;
use App\Services\AuditService;
use App\Services\NotifyService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ExpenseController extends CrudController
{
    protected string $model = Expense::class;
    protected string $module = 'expenses';
    protected array $with = ['account:id,code,name', 'paymentAccount:id,code,name', 'branch:id,name'];
    protected array $searchable = ['payee', 'reference', 'description'];
    protected array $filters = ['status', 'account_id', 'branch_id'];
    protected string $orderBy = 'date';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private AccountingService $accounting)
    {
        parent::__construct($audit);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        if ($record && $record->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ['Only pending expenses can be edited.']]);
        }
        $req = $record ? 'sometimes' : 'required';
        $bid = app('current_business')->id;

        return [
            'date'               => [$req, 'date'],
            'account_id'         => [$req, Rule::exists('accounts', 'id')->where('business_id', $bid)->where('type', 'expense')],
            'payment_account_id' => [$req, Rule::exists('accounts', 'id')->where('business_id', $bid)->whereIn('system_key', ['cash', 'bank', 'payable'])],
            'amount'             => [$req, 'numeric', 'gt:0'],
            'payee'              => 'nullable|string|max:255',
            'reference'          => 'nullable|string|max:255',
            'description'        => 'nullable|string',
            'branch_id'          => ['nullable', $this->inBusiness('branches')],
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (!$record) {
            $data['created_by'] = auth()->id();
            $data['status'] = 'pending';
        }
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        if ($record->wasRecentlyCreated) {
            app(NotifyService::class)->permission(
                app('current_business'), 'expenses.approve',
                'Expense waiting for approval',
                number_format((float) $record->amount, 2) . ($record->payee ? " to {$record->payee}" : '') . ' needs a second person to approve it.',
                '/app/approvals', auth()->id(), 'approval',
            );
        }
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->status === 'approved' ? 'Approved expenses are posted to the ledger and cannot be deleted.' : null;
    }

    public function approve(string $id): JsonResponse
    {
        $expense = DB::transaction(function () use ($id) {
            // Lock and re-check so a double click cannot post the expense twice.
            $expense = Expense::whereKey($id)->lockForUpdate()->firstOrFail();
            if ($expense->status !== 'pending') {
                throw ValidationException::withMessages(['status' => ['This expense has already been reviewed.']]);
            }
            // Maker-checker: whoever entered an expense cannot approve it (owners excepted).
            if ((int) $expense->created_by === (int) auth()->id() && !BusinessScope::isOwner(auth()->user())) {
                throw ValidationException::withMessages(['status' => ['An expense must be approved by someone other than the person who entered it.']]);
            }
            $expense->update(['status' => 'approved', 'approved_by' => auth()->id(), 'approved_at' => now()]);
            $this->accounting->recordExpense($expense);
            return $expense;
        });
        $this->audit->record('approve', 'expenses', $expense->id);
        $this->tellCreator($expense, 'approved');

        return response()->json(['success' => true, 'message' => 'Expense approved and posted.', 'data' => $expense->fresh($this->with)]);
    }

    public function reject(string $id): JsonResponse
    {
        $expense = DB::transaction(function () use ($id) {
            $expense = Expense::whereKey($id)->lockForUpdate()->firstOrFail();
            if ($expense->status !== 'pending') {
                throw ValidationException::withMessages(['status' => ['This expense has already been reviewed.']]);
            }
            $expense->update(['status' => 'rejected', 'approved_by' => auth()->id(), 'approved_at' => now()]);
            return $expense;
        });
        $this->audit->record('reject', 'expenses', $expense->id);
        $this->tellCreator($expense, 'rejected');

        return response()->json(['success' => true, 'message' => 'Expense rejected.', 'data' => $expense->fresh($this->with)]);
    }

    private function tellCreator(Expense $expense, string $outcome): void
    {
        if ((int) $expense->created_by !== (int) auth()->id()) {
            app(NotifyService::class)->user(
                \App\Models\User::find($expense->created_by), app('current_business'),
                "Your expense was {$outcome}",
                number_format((float) $expense->amount, 2) . ($expense->payee ? " to {$expense->payee}" : ''),
                '/app/expenses', $outcome === 'approved' ? 'success' : 'warning',
            );
        }
    }
}
