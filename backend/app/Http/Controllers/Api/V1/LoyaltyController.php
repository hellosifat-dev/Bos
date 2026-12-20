<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\LoyaltyTransaction;
use App\Services\AuditService;
use App\Services\MarketingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class LoyaltyController extends Controller
{
    public function __construct(private MarketingService $marketing, private AuditService $audit) {}

    /** Settings, how many points are out there and who holds the most. */
    public function index(): JsonResponse
    {
        $business = app('current_business');
        $settings = $this->marketing->loyaltySettings($business);
        $outstanding = (float) Customer::sum('loyalty_points');

        return response()->json(['success' => true, 'data' => [
            'settings'    => $settings,
            'outstanding' => round($outstanding, 2),
            'liability'   => round($outstanding * (float) $settings['point_value'], 2),
            'earned_30d'  => round((float) LoyaltyTransaction::where('type', 'earn')->where('created_at', '>=', now()->subDays(30))->sum('points'), 2),
            'redeemed_30d'=> round(-(float) LoyaltyTransaction::where('type', 'redeem')->where('created_at', '>=', now()->subDays(30))->sum('points'), 2),
            'top'         => Customer::where('loyalty_points', '>', 0)->orderByDesc('loyalty_points')->limit(10)->get(['id', 'name', 'phone', 'loyalty_points']),
            'recent'      => LoyaltyTransaction::with(['customer:id,name', 'order:id,number'])->latest('id')->limit(15)->get(),
        ]]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'enabled'         => 'required|boolean',
            'spend_per_point' => 'required|numeric|gt:0',
            'point_value'     => 'required|numeric|gt:0',
            'min_redeem'      => 'nullable|numeric|min:0',
        ]);
        $business = app('current_business');
        $settings = $business->settings ?? [];
        $settings['loyalty'] = $data + ['min_redeem' => 0];
        $business->update(['settings' => $settings]);
        $this->audit->record('update', 'loyalty', $business->id, null, $settings['loyalty']);

        return response()->json(['success' => true, 'message' => 'Loyalty settings saved.', 'data' => $this->marketing->loyaltySettings($business->fresh())]);
    }

    public function history(string $customerId): JsonResponse
    {
        $customer = Customer::findOrFail($customerId);
        return response()->json(['success' => true, 'data' => [
            'points' => (float) $customer->loyalty_points,
            'transactions' => $customer->loyalty()->with('order:id,number')->limit(100)->get(),
        ]]);
    }

    /** Add or take away points by hand (a goodwill gesture, a correction). */
    public function adjust(Request $request): JsonResponse
    {
        $data = $request->validate([
            'customer_id' => ['required', Rule::exists('customers', 'id')->where('business_id', app('current_business')->id)],
            'points'      => 'required|numeric|not_in:0',
            'note'        => 'required|string|max:255',
        ]);
        $tx = $this->marketing->movePoints(Customer::findOrFail($data['customer_id']), (float) $data['points'], 'adjust', null, $data['note']);
        $this->audit->record('update', 'loyalty', $tx->customer_id, null, $data);

        return response()->json(['success' => true, 'message' => 'Points updated.', 'data' => $tx->load('customer:id,name,loyalty_points')]);
    }
}
