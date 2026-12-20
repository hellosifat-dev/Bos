<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\CommissionRule;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

class CommissionRuleController extends CrudController
{
    protected string $model = CommissionRule::class;
    protected string $module = 'commission';
    protected string $orderBy = 'id';

    protected function query(Request $request): Builder
    {
        return parent::query($request)->with('employee:id,name,employee_code,user_id');
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'employee_id' => [$record ? 'sometimes' : 'required', $this->inBusiness('employees'), $this->uniqueInBusiness('commission_rules', 'employee_id', $record)],
            'rate'        => [$record ? 'sometimes' : 'required', 'numeric', 'gt:0', 'max:100'],
            'min_sale'    => 'nullable|numeric|min:0',
            'active'      => 'boolean',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        $data['min_sale'] = $data['min_sale'] ?? ($record ? $record->min_sale : 0);
        return $data;
    }
}
