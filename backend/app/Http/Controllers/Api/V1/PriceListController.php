<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Customer;
use App\Models\PriceList;
use App\Services\AuditService;
use App\Services\WholesaleService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Price lists: what each customer group pays. */
class PriceListController extends CrudController
{
    protected string $model = PriceList::class;
    protected string $module = 'price_lists';
    protected array $searchable = ['name', 'customer_group'];
    protected array $with = ['items.product:id,name,sku,sell_price,cost_price'];

    public function __construct(AuditService $audit, private WholesaleService $wholesale)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->withCount('items');
    }

    protected function present(Model $record): array
    {
        $customers = $record->customer_group
            ? Customer::whereRaw('LOWER(customer_group) = ?', [mb_strtolower($record->customer_group)])->count()
            : 0;
        return $record->toArray() + ['customers_count' => $customers];
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $req = $record ? 'sometimes' : 'required';
        return [
            'name'                 => [$req, 'string', 'max:80', $this->uniqueInBusiness('price_lists', 'name', $record)],
            'customer_group'       => 'nullable|string|max:64',
            'discount_percent'     => 'sometimes|numeric|min:0|max:100',
            'active'               => 'sometimes|boolean',
            'notes'                => 'nullable|string|max:2000',
            'items'                => 'sometimes|array|max:2000',
            'items.*.product_id'   => ['required', Rule::exists('products', 'id')->where('business_id', app('current_business')->id)->whereNull('deleted_at')],
            'items.*.min_quantity' => 'nullable|numeric|min:0.001|max:999999',
            'items.*.price'        => 'required|numeric|min:0|max:99999999',
        ];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules($request));
        $list = $this->wholesale->savePriceList($data);
        $this->audit->record('create', $this->module, $list->id, null, $data);
        return response()->json(['success' => true, 'message' => 'Price list saved.', 'data' => $this->present($this->query($request)->findOrFail($list->id))], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        /** @var PriceList $list */
        $list = $this->find($request, $id);
        $old = $list->toArray();
        $data = $request->validate($this->rules($request, $list));
        $this->wholesale->savePriceList($data, $list);
        $this->audit->record('update', $this->module, $list->id, $old, $data);
        return response()->json(['success' => true, 'message' => 'Price list saved.', 'data' => $this->present($this->query($request)->findOrFail($list->id))]);
    }

    /** The prices a customer gets, for the till and the order form to show. */
    public function forCustomer(string $id): JsonResponse
    {
        $customer = Customer::findOrFail($id);
        $list = $this->wholesale->listFor($customer);
        return response()->json(['success' => true, 'data' => $list ? [
            'id'               => $list->id,
            'name'             => $list->name,
            'discount_percent' => (float) $list->discount_percent,
            'items'            => $list->items->map(fn ($i) => [
                'product_id' => $i->product_id, 'min_quantity' => (float) $i->min_quantity, 'price' => (float) $i->price,
            ])->values(),
        ] : null]);
    }

    /** Customer groups in use, to pick from. */
    public function groups(): JsonResponse
    {
        $groups = Customer::whereNotNull('customer_group')->where('customer_group', '!=', '')
            ->selectRaw('customer_group, COUNT(*) as customers')->groupBy('customer_group')->orderBy('customer_group')->get();
        return response()->json(['success' => true, 'data' => $groups]);
    }
}
