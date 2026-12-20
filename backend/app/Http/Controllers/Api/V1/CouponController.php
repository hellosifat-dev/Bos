<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Coupon;
use App\Services\MarketingService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CouponController extends CrudController
{
    protected string $model = Coupon::class;
    protected string $module = 'marketing';
    protected array $searchable = ['code', 'description'];
    protected array $filters = ['status'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'code'         => [$record ? 'sometimes' : 'required', 'string', 'max:40', 'regex:/^[A-Za-z0-9_-]+$/', $this->uniqueInBusiness('coupons', 'code', $record)],
            'description'  => 'nullable|string|max:255',
            'type'         => 'in:percent,fixed',
            'value'        => [$record ? 'sometimes' : 'required', 'numeric', 'gt:0', $request->input('type', $record?->type) === 'percent' ? 'max:100' : 'max:99999999'],
            'min_order'    => 'nullable|numeric|min:0',
            'max_discount' => 'nullable|numeric|min:0',
            'max_uses'     => 'nullable|integer|min:1',
            'starts_at'    => 'nullable|date',
            'ends_at'      => 'nullable|date|after_or_equal:starts_at',
            'status'       => 'in:active,inactive',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (isset($data['code'])) {
            $data['code'] = strtoupper($data['code']);
        }
        $data['min_order'] = $data['min_order'] ?? ($record ? $record->min_order : 0);
        return $data;
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->used_count > 0 ? 'This code has been used. Switch it off instead, so past sales keep their record.' : null;
    }

    /** Check a code at the till: what it takes off an order of `amount`. */
    public function check(Request $request, MarketingService $marketing): JsonResponse
    {
        $data = $request->validate(['code' => 'required|string', 'amount' => 'required|numeric|min:0']);
        $coupon = $marketing->coupon($data['code'], (float) $data['amount']);

        return response()->json(['success' => true, 'data' => [
            'code' => $coupon->code, 'description' => $coupon->description,
            'discount' => $coupon->discountFor((float) $data['amount']),
        ]]);
    }
}
