<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Role;
use App\Models\UserRole;
use App\Services\PermissionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function stats(Request $request): JsonResponse
    {
        $business = $request->attributes->get('business');
        $canSales = app(PermissionService::class)->userCan($request->user(), 'orders.view', $business->id);
        $sales    = Order::whereIn('status', ['completed', 'returned']);

        // "Today" and "this month" are the business's own, not the server's UTC day.
        $tz         = $business->timezone ?: config('app.timezone');
        $dayStart   = now($tz)->startOfDay()->utc();
        $monthStart = now($tz)->startOfMonth()->utc();

        // Everything below is a single aggregate query; nothing loads whole tables.
        $lowStock = Product::where('track_stock', true)->where('status', 'active')
            ->whereRaw('COALESCE((SELECT SUM(s.quantity) FROM stocks s WHERE s.product_id = products.id), 0) <= products.reorder_level')
            ->count();

        $net = 'COALESCE(SUM(total - returned_total), 0)';

        $data = [
            'branches'       => Branch::where('business_id', $business->id)->count(),
            'roles'          => Role::where(fn ($q) => $q->where('is_system', true)->where('slug', '!=', 'super_admin'))->orWhere('business_id', $business->id)->count(),
            'users'          => UserRole::where('business_id', $business->id)->distinct('user_id')->count('user_id'),
            'setup_progress' => $business->setup_progress,
            'products'       => Product::count(),
            'customers'      => Customer::count(),
            'low_stock'      => $lowStock,
            'sales_today'    => round((float) (clone $sales)->where('completed_at', '>=', $dayStart)->value(\Illuminate\Support\Facades\DB::raw($net)), 2),
            'orders_today'   => (clone $sales)->where('completed_at', '>=', $dayStart)->count(),
            'sales_month'    => round((float) (clone $sales)->where('completed_at', '>=', $monthStart)->value(\Illuminate\Support\Facades\DB::raw($net)), 2),
            'receivables'    => round((float) Order::where('status', 'completed')->value(\Illuminate\Support\Facades\DB::raw(
                'COALESCE(SUM(CASE WHEN (total - returned_total - paid_total + refunded_total) > 0 THEN (total - returned_total - paid_total + refunded_total) ELSE 0 END), 0)'
            )), 2),
        ];

        // Hide revenue figures from users who cannot see orders.
        if (!$canSales) {
            foreach (['sales_today', 'orders_today', 'sales_month', 'receivables'] as $key) {
                $data[$key] = null;
            }
        }

        return response()->json(['success' => true, 'data' => $data]);
    }
}
