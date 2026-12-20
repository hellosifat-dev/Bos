<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Ticket;
use App\Models\TicketCategory;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/** Ticket categories, each with its own answer-by time and who gets new tickets. */
class TicketCategoryController extends CrudController
{
    protected string $model = TicketCategory::class;
    protected string $module = 'support';
    protected array $with = ['defaultAssignee:id,first_name,last_name'];
    protected string $orderBy = 'position';

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'                => [$record ? 'sometimes' : 'required', 'string', 'max:80', $this->uniqueInBusiness('ticket_categories', 'name', $record)],
            'internal'            => 'sometimes|boolean',
            'sla_hours'           => 'nullable|integer|min:1|max:2160',
            'default_assignee_id' => ['nullable', BusinessScope::member()],
            'position'            => 'sometimes|integer|min:0|max:999',
        ];
    }

    protected function beforeDelete(Model $record): ?string
    {
        // Tickets keep their history; they just lose the category.
        Ticket::where('category_id', $record->id)->update(['category_id' => null]);
        return null;
    }
}
