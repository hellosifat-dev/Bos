<?php

use App\Http\Controllers\Api\V1\AppController;
use App\Http\Controllers\Api\V1\ApprovalController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\PurchaseOrderController;
use App\Http\Controllers\Api\V1\SupplierBillController;
use App\Http\Controllers\Api\V1\SupplierController;
use App\Http\Controllers\Api\V1\ActivityController;
use App\Http\Controllers\Api\V1\CampaignController;
use App\Http\Controllers\Api\V1\CommissionController;
use App\Http\Controllers\Api\V1\CommissionRuleController;
use App\Http\Controllers\Api\V1\CouponController;
use App\Http\Controllers\Api\V1\DealController;
use App\Http\Controllers\Api\V1\LeadController;
use App\Http\Controllers\Api\V1\LoyaltyController;
use App\Http\Controllers\Api\V1\PipelineStageController;
use App\Http\Controllers\Api\V1\QuotationController;
use App\Http\Controllers\Api\V1\SegmentController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\SearchController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\BranchController;
use App\Http\Controllers\Api\V1\BusinessController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\PermissionController;
use App\Http\Controllers\Api\V1\RoleController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\BrandController;
use App\Http\Controllers\Api\V1\CategoryController;
use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\AttendanceController;
use App\Http\Controllers\Api\V1\ExpenseController;
use App\Http\Controllers\Api\V1\JournalController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\CustomerController;
use App\Http\Controllers\Api\V1\DepartmentController;
use App\Http\Controllers\Api\V1\DesignationController;
use App\Http\Controllers\Api\V1\EmployeeController;
use App\Http\Controllers\Api\V1\LeaveController;
use App\Http\Controllers\Api\V1\PayrollController;
use App\Http\Controllers\Api\V1\InventoryController;
use App\Http\Controllers\Api\V1\OrderController;
use App\Http\Controllers\Api\V1\PosController;
use App\Http\Controllers\Api\V1\ProductController;
use App\Http\Controllers\Api\V1\UnitController;
use App\Http\Controllers\Api\V1\WarehouseController;
use App\Http\Controllers\Api\V1\AssetController;
use App\Http\Controllers\Api\V1\CalendarController;
use App\Http\Controllers\Api\V1\DocumentController;
use App\Http\Controllers\Api\V1\EventController;
use App\Http\Controllers\Api\V1\HolidayController;
use App\Http\Controllers\Api\V1\NoticeController;
use App\Http\Controllers\Api\V1\ProjectController;
use App\Http\Controllers\Api\V1\SelfServiceController;
use App\Http\Controllers\Api\V1\ShiftController;
use App\Http\Controllers\Api\V1\TaskController;
use App\Http\Controllers\Api\V1\TicketCategoryController;
use App\Http\Controllers\Api\V1\TicketController;
use App\Http\Controllers\Api\V1\MyRequestController;
use App\Http\Controllers\Api\V1\DiningTableController;
use App\Http\Controllers\Api\V1\RestaurantController;
use App\Http\Controllers\Api\V1\AppointmentController;
use App\Http\Controllers\Api\V1\BomController;
use App\Http\Controllers\Api\V1\ProductionController;
use App\Http\Controllers\Api\V1\PriceListController;
use App\Http\Controllers\Api\V1\DeliveryController;
use Illuminate\Support\Facades\Route;

/** Register permission-guarded CRUD routes for a business-scoped resource. */
if (!function_exists('crud')) {
    function crud(string $uri, string $controller, string $module): void
    {
        Route::get($uri, [$controller, 'index'])->middleware("permission:view,{$module}");
        Route::post($uri, [$controller, 'store'])->middleware("permission:create,{$module}");
        Route::get("{$uri}/{id}", [$controller, 'show'])->middleware("permission:view,{$module}");
        Route::put("{$uri}/{id}", [$controller, 'update'])->middleware("permission:edit,{$module}");
        Route::delete("{$uri}/{id}", [$controller, 'destroy'])->middleware("permission:delete,{$module}");
    }
}

/*
|--------------------------------------------------------------------------
| API Routes — Business Operating System v1
|--------------------------------------------------------------------------
*/

Route::prefix('v1')->group(function () {

// Public demo sign-in details (only when BOS_DEMO=true).
Route::get('/demo', fn () => response()->json(['success' => true, 'data' => config('bos.demo.enabled')
    ? ['enabled' => true, 'email' => config('bos.demo.email'), 'password' => config('bos.demo.password')]
    : ['enabled' => false]]));

    // ── PUBLIC AUTH ─────────────────────────────────────────────────────
    Route::prefix('auth')->group(function () {
        Route::post('/register',        [AuthController::class, 'register'])->middleware('throttle:auth-register');
        Route::post('/login',           [AuthController::class, 'login'])->middleware('throttle:auth-login');
        Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:auth-mail');
        Route::post('/reset-password',  [AuthController::class, 'resetPassword'])->middleware('throttle:auth-login');
        Route::post('/send-otp',        [AuthController::class, 'sendOtp'])->middleware('throttle:auth-mail');
        Route::post('/verify-otp',      [AuthController::class, 'verifyOtp'])->middleware('throttle:auth-code');
    });

    // ── 2FA CHALLENGE (accepts the limited "2fa-pending" token or a full one) ──
    Route::middleware(['auth:sanctum', 'throttle:auth-code'])->post('/auth/2fa/verify', [AuthController::class, 'verify2FA']);

    // ── AUTHENTICATED (full-access tokens only) ──────────────────────────
    Route::middleware(['auth:sanctum', 'abilities:*', 'active', 'throttle:api'])->group(function () {

        Route::prefix('auth')->group(function () {
            Route::post('/logout',          [AuthController::class, 'logout']);
            Route::post('/refresh',         [AuthController::class, 'refresh']);
            Route::post('/2fa/enable',      [AuthController::class, 'enable2FA'])->middleware('throttle:auth-code');
            Route::post('/2fa/disable',     [AuthController::class, 'disable2FA'])->middleware('throttle:auth-code');
            Route::get('/sessions',         [AuthController::class, 'sessions']);
            Route::delete('/sessions/{id}', [AuthController::class, 'revokeSession']);
            Route::get('/me',               [AuthController::class, 'me']);
        });

        // Businesses (tenant-scoped via header)
        Route::middleware('tenant')->prefix('businesses')->group(function () {
            Route::get('/',                          [BusinessController::class, 'index']);
            Route::post('/',                         [BusinessController::class, 'store']);
            Route::get('/{business}',                [BusinessController::class, 'show']);
            Route::put('/{business}',                [BusinessController::class, 'update']);      // owner or businesses.edit (checked in controller)
            Route::delete('/{business}',             [BusinessController::class, 'destroy']);     // owner or businesses.delete
            Route::get('/{business}/setup-progress', [BusinessController::class, 'setupProgress']);
            Route::post('/{business}/switch',        [BusinessController::class, 'switch']);
            Route::post('/{business}/setup/{step}',  [BusinessController::class, 'updateSetupStep']);
        });

        // Business-scoped routes (require both Tenant + Business headers)
        Route::middleware(['tenant', 'business'])->group(function () {

            Route::get('dashboard/stats', [DashboardController::class, 'stats']);

            // Apps, search, notifications and the approvals inbox
            Route::get('apps',  [AppController::class, 'index']);
            Route::put('apps',  [AppController::class, 'update']);   // owner or businesses.edit (checked in controller)
            Route::get('search', [SearchController::class, 'index'])->middleware('throttle:60,1');
            Route::get('notifications',            [NotificationController::class, 'index']);
            Route::post('notifications/read-all',  [NotificationController::class, 'readAll']);
            Route::post('notifications/{id}/read', [NotificationController::class, 'read']);
            Route::get('approvals', [ApprovalController::class, 'index']);
            Route::get('me/overview', [SelfServiceController::class, 'overview']);
            Route::get('me/payslips', [SelfServiceController::class, 'payslips']);
            Route::get('team', [SelfServiceController::class, 'team']);
            Route::get('me/requests',               [MyRequestController::class, 'index']);
            Route::get('me/requests/categories',    [MyRequestController::class, 'categories']);
            Route::post('me/requests',              [MyRequestController::class, 'store'])->middleware('throttle:30,1');
            Route::get('me/requests/{id}',          [MyRequestController::class, 'show']);
            Route::post('me/requests/{id}/replies', [MyRequestController::class, 'reply'])->middleware('throttle:60,1');

            // Branches
            Route::get('branches',          [BranchController::class, 'index'])->middleware('permission:view,branches');
            Route::post('branches',         [BranchController::class, 'store'])->middleware('permission:create,branches');
            Route::get('branches/{id}',     [BranchController::class, 'show'])->middleware('permission:view,branches');
            Route::put('branches/{id}',     [BranchController::class, 'update'])->middleware('permission:edit,branches');
            Route::delete('branches/{id}',  [BranchController::class, 'destroy'])->middleware('permission:delete,branches');

            // Users
            Route::get('users',               [UserController::class, 'index'])->middleware('permission:view,users');
            Route::post('users',              [UserController::class, 'store'])->middleware('permission:create,users');
            Route::get('users/{id}',          [UserController::class, 'show'])->middleware('permission:view,users');
            Route::put('users/{id}',          [UserController::class, 'update'])->middleware('permission:edit,users');
            Route::delete('users/{id}',       [UserController::class, 'destroy'])->middleware('permission:delete,users');
            Route::post('users/{id}/roles',   [UserController::class, 'assignRole'])->middleware('permission:edit,users');
            Route::delete('users/{id}/roles', [UserController::class, 'revokeRole'])->middleware('permission:edit,users');

            // Roles
            Route::get('roles',                   [RoleController::class, 'index'])->middleware('permission:view,roles');
            Route::post('roles',                  [RoleController::class, 'store'])->middleware('permission:create,roles');
            Route::get('roles/{id}',              [RoleController::class, 'show'])->middleware('permission:view,roles');
            Route::put('roles/{id}',              [RoleController::class, 'update'])->middleware('permission:edit,roles');
            Route::delete('roles/{id}',           [RoleController::class, 'destroy'])->middleware('permission:delete,roles');
            Route::post('roles/{id}/permissions', [RoleController::class, 'syncPermissions'])->middleware('permission:edit,roles');

            // Permissions (read-only)
            Route::get('permissions', [PermissionController::class, 'index'])->middleware('permission:view,roles');

            // ── Phase 2: Products & Inventory ───────────────────────────
            crud('categories', CategoryController::class, 'categories');
            crud('brands', BrandController::class, 'brands');
            crud('units', UnitController::class, 'products');
            crud('products', ProductController::class, 'products');
            crud('warehouses', WarehouseController::class, 'warehouses');

            Route::get('inventory',               [InventoryController::class, 'index'])->middleware('permission:view,inventory');
            Route::get('inventory/movements',     [InventoryController::class, 'movements'])->middleware('permission:view,inventory');
            Route::get('inventory/products/{id}', [InventoryController::class, 'product'])->middleware('permission:view,inventory');
            Route::post('inventory/adjust',       [InventoryController::class, 'adjust'])->middleware('permission:adjust,inventory');
            Route::post('inventory/transfer',     [InventoryController::class, 'transfer'])->middleware('permission:transfer,inventory');

            // ── Phase 3: Sales & POS ────────────────────────────────────
            crud('customers', CustomerController::class, 'customers');
            Route::get('customers/{id}/statement', [CustomerController::class, 'statement'])->middleware('permission:view,customers');

            Route::get('orders',                  [OrderController::class, 'index'])->middleware('permission:view,orders');
            Route::post('orders',                 [OrderController::class, 'store'])->middleware('permission:create,orders');
            Route::get('orders/{id}',             [OrderController::class, 'show'])->middleware('permission:view,orders');
            Route::put('orders/{id}',             [OrderController::class, 'update'])->middleware('permission:edit,orders');
            Route::post('orders/{id}/complete',   [OrderController::class, 'complete'])->middleware('permission:edit,orders');
            Route::post('orders/{id}/cancel',     [OrderController::class, 'cancel'])->middleware('permission:cancel,orders');
            Route::post('orders/{id}/payments',   [OrderController::class, 'addPayment'])->middleware('permission:create,payments');
            Route::post('orders/{id}/return',     [OrderController::class, 'returnItems'])->middleware('permission:refund,orders');

            Route::get('pos/products',  [PosController::class, 'products'])->middleware('permission:view,pos');
            Route::post('pos/checkout', [PosController::class, 'checkout'])->middleware('permission:create,pos');

            // ── CRM: leads, pipeline, follow-ups, quotations ───────────
            crud('leads', LeadController::class, 'crm');
            Route::post('leads/{id}/convert', [LeadController::class, 'convert'])->middleware('permission:edit,crm');
            crud('pipeline-stages', PipelineStageController::class, 'crm');
            Route::get('deals/board',          [DealController::class, 'board'])->middleware('permission:view,crm');
            crud('deals', DealController::class, 'crm');
            Route::post('deals/{id}/move',     [DealController::class, 'move'])->middleware('permission:edit,crm');
            crud('activities', ActivityController::class, 'crm');
            Route::post('activities/{id}/complete', [ActivityController::class, 'complete'])->middleware('permission:edit,crm');

            Route::get('quotations',                [QuotationController::class, 'index'])->middleware('permission:view,quotations');
            Route::post('quotations',               [QuotationController::class, 'store'])->middleware('permission:create,quotations');
            Route::get('quotations/{id}',           [QuotationController::class, 'show'])->middleware('permission:view,quotations');
            Route::put('quotations/{id}',           [QuotationController::class, 'update'])->middleware('permission:edit,quotations');
            Route::delete('quotations/{id}',        [QuotationController::class, 'destroy'])->middleware('permission:delete,quotations');
            Route::post('quotations/{id}/convert',  [QuotationController::class, 'convert'])->middleware(['permission:edit,quotations', 'permission:create,orders']);
            Route::post('quotations/{id}/{status}', [QuotationController::class, 'status'])->whereIn('status', ['sent', 'accepted', 'declined'])->middleware('permission:edit,quotations');

            // ── Marketing: coupons, loyalty, segments, campaigns ───────
            Route::post('coupons/check', [CouponController::class, 'check'])->middleware('permission:view,pos');
            crud('coupons', CouponController::class, 'marketing');
            Route::post('segments/preview',     [SegmentController::class, 'preview'])->middleware('permission:view,marketing');
            crud('segments', SegmentController::class, 'marketing');
            Route::get('segments/{id}/members', [SegmentController::class, 'members'])->middleware('permission:view,marketing');
            Route::get('segments/{id}/export',  [SegmentController::class, 'export'])->middleware('permission:view,marketing');
            crud('campaigns', CampaignController::class, 'marketing');
            Route::post('campaigns/{id}/send',    [CampaignController::class, 'send'])->middleware('permission:edit,marketing');
            Route::get('campaigns/{id}/audience', [CampaignController::class, 'audience'])->middleware('permission:view,marketing');
            Route::get('loyalty',                  [LoyaltyController::class, 'index'])->middleware('permission:view,loyalty');
            Route::put('loyalty/settings',         [LoyaltyController::class, 'updateSettings'])->middleware('permission:manage,loyalty');
            Route::post('loyalty/adjust',          [LoyaltyController::class, 'adjust'])->middleware('permission:edit,loyalty');
            Route::get('loyalty/customers/{id}',   [LoyaltyController::class, 'history'])->middleware('permission:view,customers');

            // ── Office: projects, tasks, notices, calendar, documents, assets, shifts ──
            crud('projects', ProjectController::class, 'projects');
            Route::get('projects/{id}/summary', [ProjectController::class, 'summary'])->middleware('permission:view,projects');

            Route::get('tasks/timesheet', [TaskController::class, 'timesheet'])->middleware('permission:view,tasks');
            crud('tasks', TaskController::class, 'tasks');
            Route::post('tasks/{id}/move',                     [TaskController::class, 'move'])->middleware('permission:edit,tasks');
            Route::post('tasks/{id}/checklist',                [TaskController::class, 'addChecklist'])->middleware('permission:edit,tasks');
            Route::put('tasks/{id}/checklist/{itemId}',        [TaskController::class, 'updateChecklist'])->middleware('permission:edit,tasks');
            Route::delete('tasks/{id}/checklist/{itemId}',     [TaskController::class, 'deleteChecklist'])->middleware('permission:edit,tasks');
            Route::post('tasks/{id}/comments',                 [TaskController::class, 'comment'])->middleware('permission:view,tasks');
            Route::delete('tasks/{id}/comments/{commentId}',   [TaskController::class, 'deleteComment'])->middleware('permission:view,tasks');
            Route::post('tasks/{id}/time',                     [TaskController::class, 'logTime'])->middleware('permission:edit,tasks');
            Route::delete('tasks/{id}/time/{logId}',           [TaskController::class, 'deleteTime'])->middleware('permission:edit,tasks');
            Route::post('tasks/{id}/attachments',              [TaskController::class, 'attach'])->middleware('permission:edit,tasks');

            Route::get('notices/unread-count', [NoticeController::class, 'unreadCount'])->middleware('permission:view,notices');
            crud('notices', NoticeController::class, 'notices');
            Route::post('notices/{id}/read',   [NoticeController::class, 'markRead'])->middleware('permission:view,notices');
            Route::get('notices/{id}/reads',   [NoticeController::class, 'reads'])->middleware('permission:create,notices');

            Route::get('calendar', [CalendarController::class, 'feed'])->middleware('permission:view,calendar');
            crud('events', EventController::class, 'calendar');
            Route::post('events/{id}/respond', [EventController::class, 'respond'])->middleware('permission:view,calendar');
            Route::get('holidays',         [HolidayController::class, 'index'])->middleware('permission:view,calendar');
            Route::post('holidays',        [HolidayController::class, 'store'])->middleware('permission:manage,calendar');
            Route::put('holidays/{id}',    [HolidayController::class, 'update'])->middleware('permission:manage,calendar');
            Route::delete('holidays/{id}', [HolidayController::class, 'destroy'])->middleware('permission:manage,calendar');

            Route::get('document-folders',         [DocumentController::class, 'folders'])->middleware('permission:view,documents');
            Route::post('document-folders',        [DocumentController::class, 'storeFolder'])->middleware('permission:create,documents');
            Route::put('document-folders/{id}',    [DocumentController::class, 'updateFolder'])->middleware('permission:create,documents');
            Route::delete('document-folders/{id}', [DocumentController::class, 'destroyFolder'])->middleware('permission:delete,documents');
            Route::get('documents',                [DocumentController::class, 'index'])->middleware('permission:view,documents');
            Route::post('documents',               [DocumentController::class, 'store'])->middleware('permission:create,documents');
            Route::get('documents/{id}/download',  [DocumentController::class, 'download']);   // checked inside: folder roles or task access
            Route::delete('documents/{id}',        [DocumentController::class, 'destroy']);    // checked inside: own file, or delete rights

            Route::get('assets/stats',                  [AssetController::class, 'stats'])->middleware('permission:view,assets');
            Route::get('assets/depreciation',           [AssetController::class, 'depreciationRuns'])->middleware('permission:view,assets');
            Route::get('assets/depreciation/preview',   [AssetController::class, 'depreciationPreview'])->middleware('permission:view,assets');
            Route::post('assets/depreciation',          [AssetController::class, 'runDepreciation'])->middleware('permission:manage,assets');
            crud('assets', AssetController::class, 'assets');
            Route::post('assets/{id}/assign',      [AssetController::class, 'assign'])->middleware('permission:edit,assets');
            Route::post('assets/{id}/return',      [AssetController::class, 'takeBack'])->middleware('permission:edit,assets');
            Route::post('assets/{id}/maintenance', [AssetController::class, 'maintenance'])->middleware('permission:edit,assets');
            Route::post('assets/{id}/retire',      [AssetController::class, 'retire'])->middleware('permission:manage,assets');

            Route::get('roster',            [ShiftController::class, 'roster'])->middleware('permission:view,shifts');
            Route::put('roster',            [ShiftController::class, 'saveRoster'])->middleware('permission:manage,shifts');
            Route::post('roster/copy-week', [ShiftController::class, 'copyWeek'])->middleware('permission:manage,shifts');
            crud('shifts', ShiftController::class, 'shifts');

            // ── Support desk ──
            Route::get('support/summary',  [TicketController::class, 'summary'])->middleware('permission:view,support');
            Route::get('support/settings', [TicketController::class, 'settings'])->middleware('permission:view,support');
            Route::put('support/settings', [TicketController::class, 'updateSettings'])->middleware('permission:manage,support');
            crud('tickets', TicketController::class, 'support');
            Route::post('tickets/{id}/messages', [TicketController::class, 'message'])->middleware('permission:edit,support');
            Route::get('ticket-categories',         [TicketCategoryController::class, 'index'])->middleware('permission:view,support');
            Route::post('ticket-categories',        [TicketCategoryController::class, 'store'])->middleware('permission:manage,support');
            Route::put('ticket-categories/{id}',    [TicketCategoryController::class, 'update'])->middleware('permission:manage,support');
            Route::delete('ticket-categories/{id}', [TicketCategoryController::class, 'destroy'])->middleware('permission:manage,support');

            // Restaurant: floor plan, tabs, kitchen
            Route::get('dining-tables',         [DiningTableController::class, 'index'])->middleware('permission:view,tables');
            Route::post('dining-tables',        [DiningTableController::class, 'store'])->middleware('permission:manage,tables');
            Route::put('dining-tables/{id}',    [DiningTableController::class, 'update'])->middleware('permission:manage,tables');
            Route::delete('dining-tables/{id}', [DiningTableController::class, 'destroy'])->middleware('permission:manage,tables');
            Route::get('floor',                 [RestaurantController::class, 'floor'])->middleware('permission:view,tables');
            Route::get('tabs/history',          [RestaurantController::class, 'history'])->middleware('permission:view,tables');
            Route::post('tabs',                 [RestaurantController::class, 'open'])->middleware('permission:create,tables');
            Route::get('tabs/{id}',             [RestaurantController::class, 'show'])->middleware('permission:view,tables');
            Route::put('tabs/{id}',             [RestaurantController::class, 'update'])->middleware('permission:edit,tables');
            Route::post('tabs/{id}/items',      [RestaurantController::class, 'addItems'])->middleware('permission:create,tables');
            Route::delete('tabs/{id}/items/{item}', [RestaurantController::class, 'removeItem'])->middleware('permission:create,tables');
            Route::post('tabs/{id}/send',       [RestaurantController::class, 'send'])->middleware('permission:create,tables');
            Route::post('tabs/{id}/pay',        [RestaurantController::class, 'pay'])->middleware('permission:pay,tables');
            Route::post('tabs/{id}/move',       [RestaurantController::class, 'move'])->middleware('permission:edit,tables');
            Route::post('tabs/{id}/cancel',     [RestaurantController::class, 'cancel'])->middleware('permission:delete,tables');
            Route::put('tab-items/{item}/status', [RestaurantController::class, 'itemStatus']); // kitchen.edit or tables.edit, checked inside
            Route::get('kitchen',               [RestaurantController::class, 'kitchen'])->middleware('permission:view,kitchen');

            // Appointments
            Route::get('appointments/day',      [AppointmentController::class, 'day'])->middleware('permission:view,appointments');
            Route::get('appointments/settings', [AppointmentController::class, 'settings'])->middleware('permission:view,appointments');
            Route::put('appointments/settings', [AppointmentController::class, 'updateSettings'])->middleware('permission:manage,appointments');
            crud('appointments', AppointmentController::class, 'appointments');
            Route::post('appointments/{id}/checkout', [AppointmentController::class, 'checkout'])->middleware('permission:pay,appointments');

            // Manufacturing: bills of materials and production runs
            crud('boms', BomController::class, 'manufacturing');
            Route::get('production',                [ProductionController::class, 'index'])->middleware('permission:view,manufacturing');
            Route::post('production',               [ProductionController::class, 'store'])->middleware('permission:create,manufacturing');
            Route::get('production/{id}',           [ProductionController::class, 'show'])->middleware('permission:view,manufacturing');
            Route::put('production/{id}',           [ProductionController::class, 'update'])->middleware('permission:edit,manufacturing');
            Route::post('production/{id}/start',    [ProductionController::class, 'start'])->middleware('permission:edit,manufacturing');
            Route::post('production/{id}/complete', [ProductionController::class, 'complete'])->middleware('permission:approve,manufacturing');
            Route::post('production/{id}/cancel',   [ProductionController::class, 'cancel'])->middleware('permission:delete,manufacturing');

            // Wholesale: price lists per customer group, deliveries
            Route::get('price-lists/groups',        [PriceListController::class, 'groups'])->middleware('permission:view,price_lists');
            Route::get('customers/{id}/prices',     [PriceListController::class, 'forCustomer'])->middleware('permission:view,customers');
            crud('price-lists', PriceListController::class, 'price_lists');
            Route::get('deliveries/orders',         [DeliveryController::class, 'orders'])->middleware('permission:create,delivery');
            Route::get('deliveries/customers',      [DeliveryController::class, 'customers'])->middleware('permission:create,delivery');
            crud('deliveries', DeliveryController::class, 'delivery');
            Route::post('deliveries/{id}/status',   [DeliveryController::class, 'status'])->middleware('permission:edit,delivery');

            // ── Sales commission ────────────────────────────────────────
            crud('commission-rules', CommissionRuleController::class, 'commission');
            Route::get('commission/summary', [CommissionController::class, 'summary'])->middleware('permission:view,commission');
            Route::get('commission/entries', [CommissionController::class, 'entries'])->middleware('permission:view,commission');

            // ── Purchasing ──────────────────────────────────────────────
            crud('suppliers', SupplierController::class, 'suppliers');
            Route::get('suppliers/{id}/statement', [SupplierController::class, 'statement'])->middleware('permission:view,suppliers');

            Route::get('purchase-orders',               [PurchaseOrderController::class, 'index'])->middleware('permission:view,purchasing');
            Route::post('purchase-orders',              [PurchaseOrderController::class, 'store'])->middleware('permission:create,purchasing');
            Route::get('purchase-orders/{id}',          [PurchaseOrderController::class, 'show'])->middleware('permission:view,purchasing');
            Route::put('purchase-orders/{id}',          [PurchaseOrderController::class, 'update'])->middleware('permission:edit,purchasing');
            Route::post('purchase-orders/{id}/approve', [PurchaseOrderController::class, 'approve'])->middleware('permission:approve,purchasing');
            Route::post('purchase-orders/{id}/reject',  [PurchaseOrderController::class, 'reject'])->middleware('permission:reject,purchasing');
            Route::post('purchase-orders/{id}/cancel',  [PurchaseOrderController::class, 'cancel'])->middleware('permission:cancel,purchasing');
            Route::post('purchase-orders/{id}/receive', [PurchaseOrderController::class, 'receive'])->middleware('permission:receive,purchasing');
            Route::post('purchase-orders/{id}/return',  [PurchaseOrderController::class, 'returnItems'])->middleware('permission:receive,purchasing');

            Route::get('supplier-bills',            [SupplierBillController::class, 'index'])->middleware('permission:view,purchasing');
            Route::post('supplier-bills',           [SupplierBillController::class, 'store'])->middleware('permission:create,purchasing');
            Route::get('supplier-bills/{id}',       [SupplierBillController::class, 'show'])->middleware('permission:view,purchasing');
            Route::post('supplier-bills/{id}/pay',  [SupplierBillController::class, 'pay'])->middleware('permission:pay,purchasing');

            // ── Phase 4: HR & Payroll ───────────────────────────────────
            crud('departments', DepartmentController::class, 'employees');
            crud('designations', DesignationController::class, 'employees');
            crud('employees', EmployeeController::class, 'employees');

            Route::get('attendance',          [AttendanceController::class, 'sheet'])->middleware('permission:view,attendance');
            Route::get('attendance/summary',  [AttendanceController::class, 'summary'])->middleware('permission:view,attendance');
            Route::post('attendance',         [AttendanceController::class, 'save'])->middleware('permission:create,attendance');

            Route::get('leave-requests',               [LeaveController::class, 'index'])->middleware('permission:view,leave');
            Route::post('leave-requests',              [LeaveController::class, 'store'])->middleware('permission:create,leave');
            Route::post('leave-requests/{id}/approve', [LeaveController::class, 'approve'])->middleware('permission:approve,leave');
            Route::post('leave-requests/{id}/reject',  [LeaveController::class, 'reject'])->middleware('permission:reject,leave');
            Route::delete('leave-requests/{id}',       [LeaveController::class, 'destroy'])->middleware('permission:create,leave'); // own pending requests only, unless approver

            Route::get('payroll',                          [PayrollController::class, 'index'])->middleware('permission:view,payroll');
            Route::post('payroll',                         [PayrollController::class, 'store'])->middleware('permission:create,payroll');
            Route::get('payroll/{id}',                     [PayrollController::class, 'show'])->middleware('permission:view,payroll');
            Route::put('payroll/{id}/payslips/{slipId}',   [PayrollController::class, 'updatePayslip'])->middleware('permission:edit,payroll');
            Route::post('payroll/{id}/approve',            [PayrollController::class, 'approve'])->middleware('permission:approve,payroll');
            Route::post('payroll/{id}/pay',                [PayrollController::class, 'pay'])->middleware('permission:approve,payroll');
            Route::delete('payroll/{id}',                  [PayrollController::class, 'destroy'])->middleware('permission:delete,payroll');

            // ── Phase 5: Accounting & Reports ───────────────────────────
            crud('accounts', AccountController::class, 'accounting');
            Route::get('accounts/{id}/ledger', [AccountController::class, 'ledger'])->middleware('permission:view,accounting');

            Route::get('journal-entries',      [JournalController::class, 'index'])->middleware('permission:view,accounting');
            Route::get('journal-entries/{id}', [JournalController::class, 'show'])->middleware('permission:view,accounting');
            Route::post('journal-entries',     [JournalController::class, 'store'])->middleware('permission:create,accounting');

            crud('expenses', ExpenseController::class, 'expenses');
            Route::post('expenses/{id}/approve', [ExpenseController::class, 'approve'])->middleware('permission:approve,expenses');
            Route::post('expenses/{id}/reject',  [ExpenseController::class, 'reject'])->middleware('permission:reject,expenses');

            Route::prefix('reports')->middleware('permission:view,reports')->group(function () {
                // Financial statements also need ledger access; the rest need the source module.
                Route::get('profit-loss',   [ReportController::class, 'profitLoss'])->middleware('permission:view,accounting');
                Route::get('balance-sheet', [ReportController::class, 'balanceSheet'])->middleware('permission:view,accounting');
                Route::get('trial-balance', [ReportController::class, 'trialBalance'])->middleware('permission:view,accounting');
                Route::get('sales',         [ReportController::class, 'sales'])->middleware('permission:view,orders');
                Route::get('inventory',     [ReportController::class, 'inventory'])->middleware('permission:view,inventory');
                Route::get('expenses',      [ReportController::class, 'expenses'])->middleware('permission:view,expenses');
                Route::get('payables',      [ReportController::class, 'payables'])->middleware('permission:view,purchasing');
                Route::get('receivables',   [ReportController::class, 'receivables'])->middleware('permission:view,payments');
                Route::get('crm',           [ReportController::class, 'crm'])->middleware('permission:view,crm');
                Route::get('purchases',     [ReportController::class, 'purchases'])->middleware('permission:view,purchasing');
            });

            // Audit Logs
            Route::get('audit-logs', [AuditLogController::class, 'index'])->middleware('permission:view,audit_logs');
        });
    });
});
