<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\DineTab;
use App\Models\DiningTable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/** The restaurant's tables, grouped by area on the floor plan. */
class DiningTableController extends CrudController
{
    protected string $model = DiningTable::class;
    protected string $module = 'tables';
    protected array $searchable = ['name', 'area'];
    protected string $orderBy = 'position';

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'      => [$record ? 'sometimes' : 'required', 'string', 'max:40', $this->uniqueInBusiness('dining_tables', 'name', $record)],
            'area'      => 'nullable|string|max:40',
            'seats'     => 'sometimes|integer|min:1|max:50',
            'position'  => 'sometimes|integer|min:0|max:999',
            'active'    => 'sometimes|boolean',
            'branch_id' => ['nullable', $this->inBusiness('branches')],
        ];
    }

    protected function beforeDelete(Model $record): ?string
    {
        return DineTab::where('table_id', $record->id)->where('status', 'open')->exists()
            ? 'This table has an open tab. Close it first.'
            : null;
    }
}
