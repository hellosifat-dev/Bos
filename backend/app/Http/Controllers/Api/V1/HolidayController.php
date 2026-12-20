<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Holiday;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/** Public and company holidays. They show on the calendar and are skipped in rosters. */
class HolidayController extends CrudController
{
    protected string $model = Holiday::class;
    protected string $module = 'calendar';
    protected string $orderBy = 'date';

    protected function query(Request $request): Builder
    {
        return parent::query($request)->when($request->query('year'), fn ($q, $y) => $q->whereYear('date', (int) $y));
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name' => [$record ? 'sometimes' : 'required', 'string', 'max:120'],
            'date' => [$record ? 'sometimes' : 'required', 'date', $this->uniqueInBusiness('holidays', 'date', $record)],
        ];
    }
}
