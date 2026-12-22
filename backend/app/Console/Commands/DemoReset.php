<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\SetupService;
use Illuminate\Console\Command;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use RuntimeException;

/**
 * Wipe the database and fill it with a realistic shop: branches, catalogue,
 * customers, staff, six weeks of sales, expenses and a paid payroll run.
 *
 * Everything goes through the real API (in-process requests), so the demo
 * data obeys the same validation, stock and ledger rules as real use.
 * Runs only when BOS_DEMO=true, because it deletes every row.
 */
class DemoReset extends Command
{
    protected $signature = 'bos:demo
        {--force : Run even when BOS_DEMO is off (wipes the database)}
        {--if-stale : Skip when the demo was already reset today}
        {--tick : Do not reset; just ring up a few new sales now (run hourly in shop hours)}';
    protected $description = 'Reset the database to the public demo data set';

    private array $headers = [];
    private int $days = 42;
    private Carbon $start;
    private Carbon $realNow;

    public function handle(SetupService $setup): int
    {
        if (!config('bos.demo.enabled') && !$this->option('force')) {
            $this->error('BOS_DEMO is off. This command deletes all data; pass --force to run it anyway.');
            return self::FAILURE;
        }

        if ($this->option('tick')) {
            return $this->tick();
        }

        $marker = storage_path('app/demo-reset-date');
        $today  = Carbon::now('Asia/Dhaka')->toDateString();
        if ($this->option('if-stale') && @file_get_contents($marker) === $today
            && rescue(fn () => User::where('email', config('bos.demo.email'))->exists(), false, false)) {
            $this->info('Demo data is from today; nothing to do.');
            return self::SUCCESS;
        }

        mt_srand(20261220);
        $this->call('migrate:fresh', ['--force' => true]);
        $this->call('db:seed', ['--force' => true]);
        // Files uploaded to the old data go with it.
        \Illuminate\Support\Facades\Storage::disk('local')->deleteDirectory('documents');

        // Seed tokens must not expire while the clock is moved back.
        config(['sanctum.expiration' => null]);

        $tz    = 'Asia/Dhaka';
        $this->realNow = Carbon::now();
        $start = Carbon::now($tz)->subDays($this->days)->setTime(9, 0)->utc();
        $this->start = $start->copy();
        Carbon::setTestNow($start);

        try {
            $owner = $setup->createOwner(config('bos.demo.email'), config('bos.demo.password'), 'Rahim Uddin')
                ?? User::where('email', config('bos.demo.email'))->firstOrFail();
            $this->headers = [
                'Authorization' => 'Bearer ' . $owner->createToken('demo-seed')->plainTextToken,
                'X-Tenant-ID'   => (string) $owner->tenants()->value('tenants.id'),
            ];
            // The demo owner runs five businesses: the shop, a restaurant, a salon, a bakery factory and a distributor.
            \App\Models\Tenant::whereKey($this->headers['X-Tenant-ID'])->update(['max_businesses' => 7, 'max_users' => 25]);
            $this->seedShop($tz);
            $this->seedTypePacks($tz);
            $this->seedFactory($tz);
            $this->seedDistributor($tz);
        } finally {
            Carbon::setTestNow();
        }

        $owner->tokens()->where('name', 'demo-seed')->delete();
        @file_put_contents($marker, $today);
        $this->info('Demo data ready: ' . config('bos.demo.email'));

        return self::SUCCESS;
    }

    private function seedShop(string $tz): void
    {
        $business = $this->api('POST', 'businesses', [
            'name' => 'Rahim Traders', 'legal_name' => 'Rahim Traders Ltd.', 'business_types' => ['retail', 'multi_branch', 'corporate'],
            'country' => 'BD', 'currency' => 'BDT', 'timezone' => $tz,
            'email' => 'hello@rahimtraders.test', 'phone' => '+880 1700-000000',
        ])['data']['id'];
        $this->headers['X-Business-ID'] = (string) $business;

        $this->api('PUT', "businesses/{$business}", ['settings' => ['weekend_days' => [5]]]); // Friday off
        // 1 point per 100 spent, worth 1 taka each: 1% back.
        $this->api('PUT', 'loyalty/settings', ['enabled' => true, 'spend_per_point' => 100, 'point_value' => 1, 'min_redeem' => 20]);

        // Branches and a warehouse for each.
        $hq = $this->api('GET', 'branches')['data'][0]['id'];
        $this->api('PUT', "branches/{$hq}", ['name' => 'Gulshan (Head office)', 'city' => 'Dhaka']);
        $this->api('POST', 'branches', ['name' => 'Mirpur', 'code' => 'MIR', 'city' => 'Dhaka', 'phone' => '+880 1700-000011']);
        $this->api('POST', 'branches', ['name' => 'Chattogram', 'code' => 'CTG', 'city' => 'Chattogram', 'phone' => '+880 1700-000022']);

        // Catalogue.
        $cats = [];
        foreach (['Groceries', 'Beverages', 'Snacks', 'Personal care', 'Household'] as $c) {
            $cats[$c] = $this->api('POST', 'categories', ['name' => $c])['data']['id'];
        }
        $units = [];
        foreach ([['Piece', 'pc'], ['Kilogram', 'kg'], ['Litre', 'L'], ['Pack', 'pk']] as [$n, $s]) {
            $units[$s] = $this->api('POST', 'units', ['name' => $n, 'short_name' => $s])['data']['id'];
        }
        $brands = [];
        foreach (['Pran', 'Radhuni', 'Teer', 'Fresh', 'Keya'] as $b) {
            $brands[$b] = $this->api('POST', 'brands', ['name' => $b])['data']['id'];
        }

        // [name, sku, category, unit, brand, cost, price, tax %, opening stock, reorder level]
        $catalogue = [
            ['Miniket Rice 5 kg', 'RICE-5', 'Groceries', 'pk', 'Fresh', 340, 395, 0, 120, 20],
            ['Red Lentils 1 kg', 'DAL-1', 'Groceries', 'kg', 'Fresh', 105, 130, 0, 150, 25],
            ['Soybean Oil 2 L', 'OIL-2', 'Groceries', 'pc', 'Teer', 310, 355, 5, 90, 15],
            ['Sugar 1 kg', 'SUGAR-1', 'Groceries', 'kg', 'Fresh', 118, 135, 0, 140, 25],
            ['Turmeric Powder 200 g', 'SPICE-TUR', 'Groceries', 'pc', 'Radhuni', 62, 80, 5, 80, 15],
            ['Chilli Powder 200 g', 'SPICE-CHI', 'Groceries', 'pc', 'Radhuni', 70, 90, 5, 14, 15],
            ['Mineral Water 1.5 L', 'WATER-15', 'Beverages', 'pc', 'Fresh', 22, 30, 5, 300, 50],
            ['Mango Juice 1 L', 'JUICE-MNG', 'Beverages', 'pc', 'Pran', 85, 110, 5, 110, 20],
            ['Black Tea 400 g', 'TEA-400', 'Beverages', 'pc', 'Fresh', 190, 235, 5, 9, 10],
            ['Potato Crackers', 'SNK-CRK', 'Snacks', 'pk', 'Pran', 18, 25, 5, 260, 40],
            ['Butter Cookies', 'SNK-COOK', 'Snacks', 'pk', 'Pran', 55, 75, 5, 120, 20],
            ['Toilet Soap 125 g', 'SOAP-125', 'Personal care', 'pc', 'Keya', 42, 55, 5, 180, 30],
            ['Shampoo 180 ml', 'SHMP-180', 'Personal care', 'pc', 'Keya', 165, 210, 5, 6, 10],
            ['Toothpaste 150 g', 'PASTE-150', 'Personal care', 'pc', 'Keya', 98, 125, 5, 95, 20],
            ['Dish Wash Liquid 500 ml', 'DISH-500', 'Household', 'pc', 'Teer', 88, 115, 5, 85, 15],
            ['Detergent Powder 1 kg', 'DET-1', 'Household', 'kg', 'Teer', 135, 170, 5, 100, 20],
        ];
        $products = [];
        foreach ($catalogue as [$name, $sku, $cat, $unit, $brand, $cost, $price, $tax, $stock, $reorder]) {
            $p = $this->api('POST', 'products', [
                'name' => $name, 'sku' => $sku, 'category_id' => $cats[$cat], 'unit_id' => $units[$unit],
                'brand_id' => $brands[$brand], 'cost_price' => $cost, 'sell_price' => $price, 'tax_rate' => $tax,
                'reorder_level' => $reorder, 'opening_stock' => $stock,
            ])['data'];
            $products[] = ['id' => $p['id'], 'price' => $price, 'stock' => $stock, 'reorder' => $reorder, 'cost' => $cost, 'cat' => $cat];
        }
        $this->api('POST', 'products', [
            'name' => 'Home delivery', 'sku' => 'SRV-DELIVERY', 'type' => 'service', 'sell_price' => 60,
        ]);
        // Created after the catalogue, so opening stock lands in the default warehouse.
        $main = $this->api('GET', 'warehouses')['data'][0]['id'];
        $back = $this->api('POST', 'warehouses', ['name' => 'Back store', 'code' => 'BACK'])['data']['id'];
        $this->api('POST', 'inventory/transfer', [
            'product_id' => $products[0]['id'], 'to_warehouse_id' => $back,
            'from_warehouse_id' => $main, 'quantity' => 30,
        ]);

        // Suppliers: who restocks which shelves.
        $suppliers = [];
        foreach ([
            ['Groceries', 'Fresh Foods Wholesale', 'Abdul Malek', '+880 1711-200301', 15, 0],
            ['Beverages', 'Dhaka Beverage Traders', 'Sabina Yasmin', '+880 1811-200302', 7, 0],
            ['Snacks', 'Dhaka Beverage Traders', null, null, 7, 0],
            ['Personal care', 'City Home Care Supply', 'Rafiq Islam', '+880 1911-200303', 30, 18500],
            ['Household', 'City Home Care Supply', null, null, 30, 0],
        ] as [$cat, $name, $contact, $phone, $terms, $opening]) {
            $suppliers[$cat] = collect($suppliers)->firstWhere('name', $name)
                ?? ['name' => $name, 'id' => $this->api('POST', 'suppliers', array_filter([
                    'name' => $name, 'contact_person' => $contact, 'phone' => $phone, 'payment_terms_days' => $terms, 'opening_balance' => $opening,
                ], fn ($v) => $v !== null && $v !== 0))['data']['id']];
        }
        $transport = $this->api('POST', 'suppliers', ['name' => 'Quick Haul Transport', 'phone' => '+880 1611-200304', 'payment_terms_days' => 7])['data']['id'];

        // Customers.
        // Shoppers (pay at the till, collect points) and trade accounts (buy on credit with terms).
        $customers = $shoppers = [];
        foreach ([
            ['Nusrat Jahan', '+880 1711-100201', ['customer_group' => 'VIP', 'birthday' => '1991-' . $this->realNow->copy()->setTimezone($tz)->addDays(9)->format('m-d')]],
            ['Tanvir Hasan', '+880 1811-100202', ['customer_group' => 'Regular']],
            ['Farhana Akter', '+880 1911-100203', ['customer_group' => 'Regular', 'email' => 'farhana@example.com']],
            ['Mahmudul Karim', '+880 1611-100204', ['customer_group' => 'Regular']],
            ['Shirin Sultana', '+880 1511-100205', ['customer_group' => 'VIP']],
            ['Arif Chowdhury', '+880 1711-100206', ['customer_group' => 'Regular']],
            ['Green Leaf Café', '+880 1811-100207', ['customer_group' => 'Wholesale', 'credit_limit' => 60000, 'payment_terms_days' => 30]],
            ['Dhaka Office Supplies', '+880 1911-100208', ['customer_group' => 'Corporate', 'credit_limit' => 40000, 'payment_terms_days' => 15, 'email' => 'accounts@dhakaoffice.test']],
            ['Bismillah Hotel', '+880 1711-100209', ['customer_group' => 'Wholesale', 'credit_limit' => 25000, 'payment_terms_days' => 7]],
        ] as [$name, $phone, $extra]) {
            $id = $this->api('POST', 'customers', ['name' => $name, 'phone' => $phone] + $extra)['data']['id'];
            empty($extra['payment_terms_days']) ? $shoppers[] = $id : $customers[] = $id;
        }

        // Discount codes customers bring to the till.
        $this->api('POST', 'coupons', ['code' => 'WELCOME10', 'description' => 'First visit: 10% off', 'type' => 'percent', 'value' => 10, 'min_order' => 500, 'max_discount' => 300]);
        $this->api('POST', 'coupons', ['code' => 'EID500', 'description' => 'Eid offer', 'type' => 'fixed', 'value' => 500, 'min_order' => 5000, 'max_uses' => 50,
            'ends_at' => Carbon::now($tz)->addDays($this->days + 20)->toDateString()]);

        // People.
        $depts = [];
        foreach (['Sales', 'Store', 'Accounts'] as $d) {
            $depts[$d] = $this->api('POST', 'departments', ['name' => $d])['data']['id'];
        }
        $joined = Carbon::now($tz)->subMonths(8)->startOfMonth()->toDateString();
        foreach ([
            ['Karim Ahmed', 'E-001', 'Sales', 'Cashier', 18000],
            ['Sumaiya Islam', 'E-002', 'Sales', 'Cashier', 18000],
            ['Jamal Uddin', 'E-003', 'Store', 'Storekeeper', 20000],
            ['Rubina Begum', 'E-004', 'Accounts', 'Accountant', 32000],
            ['Habib Rahman', 'E-005', 'Sales', 'Branch supervisor', 38000],
        ] as [$name, $code, $dept, $title, $salary]) {
            $desig = $this->api('POST', 'designations', ['name' => $title, 'department_id' => $depts[$dept]])['data']['id'] ?? null;
            $this->api('POST', 'employees', [
                'name' => $name, 'employee_code' => $code, 'join_date' => $joined,
                'department_id' => $depts[$dept], 'designation_id' => $desig,
                'basic_salary' => $salary, 'allowances' => round($salary * 0.15), 'deductions' => 0,
            ]);
        }

        // Staff logins (random passwords: they only fill the users and roles screens).
        foreach ([['Karim Ahmed', 'karim@rahimtraders.test', 'cashier'], ['Rubina Begum', 'rubina@rahimtraders.test', 'accountant']] as [$n, $e, $slug]) {
            $roleId = collect($this->api('GET', 'roles?per_page=100')['data'])->firstWhere('slug', $slug)['id'] ?? null;
            $this->api('POST', 'users', ['name' => $n, 'email' => $e, 'password' => bin2hex(random_bytes(12)), 'role_id' => $roleId]);
        }

        $accounts = collect($this->api('GET', 'accounts?all=1')['data'])->keyBy('code');

        // Karim rings up sales under his own login and earns 1.5% commission on them.
        $karim = User::where('email', 'karim@rahimtraders.test')->first();
        $cashierHeaders = null;
        if ($karim) {
            \App\Models\Employee::withoutGlobalScopes()->where('business_id', $business)->where('employee_code', 'E-001')->update(['user_id' => $karim->id]);
            $karimEmployee = \App\Models\Employee::withoutGlobalScopes()->where('business_id', $business)->where('employee_code', 'E-001')->value('id');
            $this->try('POST', 'commission-rules', ['employee_id' => $karimEmployee, 'rate' => 1.5, 'min_sale' => 0, 'active' => true]);
            $cashierHeaders = ['Authorization' => 'Bearer ' . $karim->createToken('demo-seed')->plainTextToken] + $this->headers;
        }

        // Six weeks of trading.
        $methods = ['cash', 'cash', 'cash', 'card', 'mobile'];
        for ($d = $this->days; $d >= 0; $d--) {
            // Never stamp anything later than the real clock (today is still under way).
            Carbon::setTestNow($this->start->copy()->addDays($this->days - $d)->min($this->realNow));

            $isFriday = Carbon::now($tz)->isFriday();
            $sales = $isFriday ? mt_rand(1, 3) : mt_rand(4, 9);
            if ($d === 0) {
                $sales = max(2, (int) floor($sales / 2)); // today is still under way
            }

            for ($i = 0; $i < $sales; $i++) {
                $next = Carbon::now()->addMinutes(mt_rand(20, 70));
                if ($next->gt($this->realNow)) {
                    break;
                }
                Carbon::setTestNow($next);
                $items = $this->basket($products);
                if (!$items) {
                    continue;
                }
                // Some shoppers give their phone number for points; now and then one brings a code.
                $sale = ['items' => $items];
                if (mt_rand(1, 3) === 1) {
                    $sale['customer_id'] = $shoppers[array_rand($shoppers)];
                    if (mt_rand(1, 8) === 1) {
                        $sale['loyalty_points'] = 20;
                    }
                }
                if (mt_rand(1, 14) === 1 && $this->total($items, $products) >= 500) {
                    $sale['coupon_code'] = 'WELCOME10';
                }
                $method = $methods[array_rand($methods)];
                $rewarded = isset($sale['loyalty_points']) || isset($sale['coupon_code']);
                // With a coupon or points the server works out the total, so pay it right after.
                $sale['payments'] = $rewarded ? [] : [['amount' => $this->total($items, $products), 'method' => $method]];
                $seller = $cashierHeaders && mt_rand(0, 1) ? $cashierHeaders : null;
                $order = $this->as($seller, fn () => $this->try('POST', 'pos/checkout', $sale));
                if (!$order && $rewarded) {
                    unset($sale['loyalty_points'], $sale['coupon_code']);
                    $rewarded = false;
                    $sale['payments'] = [['amount' => $this->total($items, $products), 'method' => $method]];
                    $order = $this->as($seller, fn () => $this->try('POST', 'pos/checkout', $sale));
                }
                if ($order) {
                    $this->consume($items, $products);
                    if ($rewarded && (float) $order['data']['total'] > 0) {
                        $this->try('POST', "orders/{$order['data']['id']}/payments", ['amount' => $order['data']['total'], 'method' => $method]);
                    }
                }
            }

            // A credit sale to a regular customer about twice a week.
            if (!$isFriday && mt_rand(1, 3) === 1) {
                $items = $this->basket($products, 3, 6);
                if ($items) {
                    $total = $this->total($items, $products);
                    $paid  = mt_rand(0, 1) ? round($total * 0.5, -1) : 0;
                    $order = $this->try('POST', 'orders', [
                        'customer_id' => $customers[array_rand($customers)], 'items' => $items, 'complete' => true,
                        'payments' => $paid > 0 ? [['amount' => $paid, 'method' => 'bank']] : [],
                    ]);
                    if ($order) {
                        $this->consume($items, $products);
                        // Older invoices are usually settled later.
                        if ($d > 10 && mt_rand(0, 2) > 0) {
                            $this->try('POST', "orders/{$order['data']['id']}/payments", ['amount' => $order['data']['balance_due'], 'method' => 'bank']);
                        }
                    }
                }
            }

            // Weekly restock of anything running low (keeps a few items low on purpose):
            // one purchase order per supplier, approved and received the same day.
            if (Carbon::now($tz)->isSaturday()) {
                $orders = [];
                foreach ($products as $k => $p) {
                    if ($p['stock'] < $p['reorder'] * 3 && !in_array($k, [5, 8, 12], true)) {
                        $orders[$suppliers[$p['cat']]['id']][$k] = $p['reorder'] * 4;
                    }
                }
                foreach ($orders as $supplierId => $lines) {
                    $po = $this->try('POST', 'purchase-orders', [
                        'supplier_id' => $supplierId,
                        'items' => collect($lines)->map(fn ($q, $k) => ['product_id' => $products[$k]['id'], 'quantity' => $q, 'unit_cost' => $products[$k]['cost']])->values()->all(),
                    ]);
                    if (!$po) {
                        continue;
                    }
                    $this->api('POST', "purchase-orders/{$po['data']['id']}/approve");
                    $bill = $this->api('POST', "purchase-orders/{$po['data']['id']}/receive", ['supplier_reference' => 'INV-' . mt_rand(10000, 99999)]);
                    foreach ($lines as $k => $q) {
                        $products[$k]['stock'] += $q;
                    }
                    // Older deliveries have been paid by bank.
                    if ($d > 12) {
                        $this->try('POST', "supplier-bills/{$bill['data']['id']}/pay", ['amount' => $bill['data']['total'], 'method' => 'bank', 'reference' => 'TRX-' . mt_rand(100000, 999999)]);
                    }
                }
                $this->try('POST', 'supplier-bills', [
                    'supplier_id' => $transport, 'account_id' => $accounts['6900']['id'],
                    'total' => mt_rand(12, 20) * 100, 'description' => 'Delivery van hire',
                ]);
            }

            // A return now and then.
            if ($d % 9 === 4) {
                $last = $this->api('GET', 'orders?channel=pos&per_page=1')['data'][0] ?? null;
                if ($last) {
                    $this->try('POST', "orders/{$last['id']}/return", []);
                }
            }

            // Monthly bills on the 1st, weekly small expenses.
            if (Carbon::now($tz)->day === 1 || $d === $this->days) {
                $this->expense($accounts['6100']['id'], $accounts['1010']['id'], 65000, 'Gulshan Properties', 'Shop rent');
                $this->expense($accounts['6200']['id'], $accounts['1010']['id'], mt_rand(80, 120) * 100, 'DESCO', 'Electricity');
            }
            if (Carbon::now($tz)->isSunday()) {
                $this->expense($accounts['6300']['id'], $accounts['1000']['id'], mt_rand(8, 25) * 100, 'Local market', 'Bags and receipt rolls');
            }
        }

        // Last month's payroll, approved and paid on the 1st of this month.
        $period = Carbon::now($tz)->subMonthNoOverflow()->format('Y-m');
        $run = $this->try('POST', 'payroll', ['period' => $period]);
        if ($run) {
            $this->api('POST', "payroll/{$run['data']['id']}/approve");
            $this->api('POST', "payroll/{$run['data']['id']}/pay");
        }

        // One purchase order on the way and one waiting for approval.
        $onTheWay = $this->try('POST', 'purchase-orders', [
            'supplier_id' => $suppliers['Groceries']['id'], 'expected_date' => Carbon::now($tz)->addDays(2)->toDateString(),
            'items' => [['product_id' => $products[5]['id'], 'quantity' => 60, 'unit_cost' => 68], ['product_id' => $products[0]['id'], 'quantity' => 40, 'unit_cost' => 338]],
        ]);
        if ($onTheWay) {
            $this->api('POST', "purchase-orders/{$onTheWay['data']['id']}/approve");
        }
        $this->try('POST', 'purchase-orders', [
            'supplier_id' => $suppliers['Personal care']['id'], 'notes' => 'Shampoo is nearly out at Gulshan.',
            'items' => [['product_id' => $products[12]['id'], 'quantity' => 48, 'unit_cost' => 160], ['product_id' => $products[11]['id'], 'quantity' => 120, 'unit_cost' => 41]],
        ]);
        $this->try('POST', 'purchase-orders', [
            'supplier_id' => $suppliers['Beverages']['id'],
            'items' => [['product_id' => $products[8]['id'], 'quantity' => 40, 'unit_cost' => 188]],
        ]);

        $this->seedCrm($tz, $products, $customers, $shoppers);
        $this->seedOffice($tz, $customers);
        $this->seedSupport($tz, $customers, $shoppers);
        if ($karim) {
            $karim->tokens()->where('name', 'demo-seed')->delete();
        }

        // Today's attendance and one pending leave request.
        $employees = $this->api('GET', 'employees?per_page=100')['data'];
        $this->try('POST', 'attendance', [
            'date' => Carbon::now($tz)->toDateString(),
            'records' => collect($employees)->map(fn ($e, $i) => [
                'employee_id' => $e['id'], 'status' => $i === 2 ? 'late' : 'present', 'check_in' => $i === 2 ? '10:25' : '09:0' . $i,
            ])->values()->all(),
        ]);
        if ($employees) {
            $next = Carbon::now($tz)->next(Carbon::MONDAY);
            $this->try('POST', 'leave-requests', [
                'employee_id' => $employees[1]['id'], 'type' => 'annual',
                'start_date' => $next->toDateString(), 'end_date' => $next->copy()->addDay()->toDateString(),
                'reason' => 'Family wedding in Sylhet',
            ]);
        }

        // Something under the bell on a visitor's first look.
        $biz = \App\Models\Business::find($business);
        $owner = $biz ? User::find($biz->owner_id) : null;
        if ($owner) {
            $notify = app(\App\Services\NotifyService::class);
            $notify->user($owner, $biz, 'Welcome to Rahim Traders', 'Every app is on the Apps page. Switch apps on or off in Settings, Apps; staff only see what their role allows.', '/app/home');
            if ($employees) {
                $notify->user($owner, $biz, 'Leave request: ' . $employees[1]['name'], 'Annual leave next Monday and Tuesday. Decide it in Approvals.', '/app/approvals', 'approval');
            }
        }
    }

    /** Run API calls with other headers (another user's login), then go back. */
    private function as(?array $headers, callable $fn): mixed
    {
        if (!$headers) {
            return $fn();
        }
        $saved = $this->headers;
        $this->headers = $headers;
        try {
            return $fn();
        } finally {
            $this->headers = $saved;
        }
    }

    /** Leads, a pipeline of deals, follow-ups, quotations, customer lists and campaigns. */
    private function seedCrm(string $tz, array $products, array $trade, array $shoppers): void
    {
        $now = Carbon::now($tz);
        $item = fn (int $k, float $q, ?float $price = null) => array_filter(['product_id' => $products[$k]['id'], 'quantity' => $q, 'unit_price' => $price], fn ($v) => $v !== null);
        $this->api('GET', 'deals/board'); // creates the default stages
        $stages = collect($this->api('GET', 'pipeline-stages?all=1')['data'])->keyBy('name');
        $stage = fn (string $name) => $stages[$name]['id'] ?? null;

        // Leads still being worked on.
        $leads = [];
        foreach ([
            ['Sea Breeze Restaurant', 'Kamal Hossain', '+880 1712-300401', 'referral', 'qualified', 45000, 'Wants weekly supply of rice, oil and drinks.'],
            ['Uttara Day Care', 'Rokeya Begum', '+880 1812-300402', 'facebook', 'contacted', 18000, 'Asked for a price list for snacks and juice.'],
            ['Bright Future School', 'Imran Ali', '+880 1912-300403', 'website', 'new', 60000, 'Canteen for 400 students.'],
            ['Hotel Paradise', 'Selim Reza', '+880 1612-300404', 'phone', 'new', 35000, null],
            ['Mim Beauty Parlour', 'Mim Akter', '+880 1512-300405', 'walk_in', 'lost', 8000, 'Found a cheaper supplier nearby.'],
            ['Rangpur Traders', 'Abdul Malek', '+880 1712-300406', 'event', 'contacted', 120000, 'Met at the Dhaka trade fair.'],
        ] as [$company, $name, $phone, $source, $status, $value, $notes]) {
            $leads[$company] = $this->try('POST', 'leads', array_filter(['name' => $name, 'company' => $company, 'phone' => $phone, 'source' => $source,
                'status' => $status, 'estimated_value' => $value, 'notes' => $notes]))['data']['id'] ?? null;
        }
        // One became a customer with a deal; follow-ups on the others.
        $converted = $leads['Sea Breeze Restaurant'] ? $this->try('POST', "leads/{$leads['Sea Breeze Restaurant']}/convert", [
            'create_deal' => true, 'deal' => ['title' => 'Sea Breeze weekly supply', 'value' => 45000, 'stage_id' => $stage('Negotiation'), 'expected_close' => $now->copy()->addDays(5)->toDateString()],
        ]) : null;
        if ($leads['Uttara Day Care']) {
            $this->try('POST', 'activities', ['subject_type' => 'lead', 'subject_id' => $leads['Uttara Day Care'], 'type' => 'call', 'title' => 'Call Rokeya about the price list', 'due_at' => $now->copy()->setTime(15, 30)->utc()->toDateTimeString()]);
        }
        if ($leads['Bright Future School']) {
            $this->try('POST', 'activities', ['subject_type' => 'lead', 'subject_id' => $leads['Bright Future School'], 'type' => 'meeting', 'title' => 'Visit the school canteen', 'due_at' => $now->copy()->addDays(2)->setTime(11, 0)->utc()->toDateTimeString()]);
        }
        if ($leads['Rangpur Traders']) {
            $this->try('POST', 'activities', ['subject_type' => 'lead', 'subject_id' => $leads['Rangpur Traders'], 'type' => 'email', 'title' => 'Send wholesale rates to Abdul Malek', 'due_at' => $now->copy()->subDay()->setTime(12, 0)->utc()->toDateTimeString()]);
        }

        // Deals with trade customers across the pipeline.
        [$cafe, $office, $hotel] = $trade + [null, null, null];
        $deals = [];
        foreach ([
            ['Café monthly grocery contract', $cafe, 85000, 'Proposal sent', 12],
            ['Office pantry restock (Q1)', $office, 32000, 'Contacted', 20],
            ['Hotel kitchen oil and rice', $hotel, 54000, 'New', 30],
            ['Corporate Eid gift boxes', $office, 150000, 'Negotiation', 8],
            ['Café cold drinks for summer', $cafe, 26000, 'Won', -6],
            ['Hotel cleaning supplies', $hotel, 18000, 'Lost', -10],
        ] as [$title, $customer, $value, $stageName, $closeIn]) {
            $deal = $this->try('POST', 'deals', ['title' => $title, 'customer_id' => $customer, 'value' => $value, 'expected_close' => $now->copy()->addDays($closeIn)->toDateString()]);
            if (!$deal) {
                continue;
            }
            $deals[$title] = $deal['data']['id'];
            if ($stageName !== 'New') {
                $this->try('POST', "deals/{$deal['data']['id']}/move", array_filter(['stage_id' => $stage($stageName), 'lost_reason' => $stageName === 'Lost' ? 'Price too high' : null]));
            }
        }
        if (isset($deals['Corporate Eid gift boxes'])) {
            $this->try('POST', 'activities', ['subject_type' => 'deal', 'subject_id' => $deals['Corporate Eid gift boxes'], 'type' => 'meeting', 'title' => 'Agree final price for 300 gift boxes', 'due_at' => $now->copy()->setTime(17, 0)->utc()->toDateTimeString()]);
        }
        if (isset($deals['Office pantry restock (Q1)'])) {
            $this->try('POST', 'activities', ['subject_type' => 'deal', 'subject_id' => $deals['Office pantry restock (Q1)'], 'type' => 'task', 'title' => 'Prepare a quotation for the pantry list', 'due_at' => $now->copy()->subDays(2)->setTime(10, 0)->utc()->toDateTimeString()]);
        }
        if ($trade) {
            $this->try('POST', 'activities', ['subject_type' => 'customer', 'subject_id' => $trade[0], 'type' => 'call', 'title' => 'Remind Green Leaf Café about the overdue invoice', 'due_at' => $now->copy()->setTime(12, 0)->utc()->toDateTimeString()]);
            $this->try('POST', 'activities', ['subject_type' => 'customer', 'subject_id' => $trade[0], 'type' => 'note', 'title' => 'Prefers delivery before 10am.']);
        }

        // Quotations: one drafted, one sent with a deal, one accepted, one already invoiced.
        if ($cafe && isset($deals['Café monthly grocery contract'])) {
            $q = $this->try('POST', 'quotations', ['customer_id' => $cafe, 'deal_id' => $deals['Café monthly grocery contract'], 'valid_until' => $now->copy()->addDays(10)->toDateString(),
                'discount' => 1500, 'terms' => 'Delivery every Saturday. Payment within 30 days.', 'items' => [$item(0, 40), $item(1, 30), $item(5, 60), $item(8, 24)]]);
            if ($q) {
                $this->try('POST', "quotations/{$q['data']['id']}/sent");
            }
        }
        if ($office) {
            $this->try('POST', 'quotations', ['customer_id' => $office, 'deal_id' => $deals['Office pantry restock (Q1)'] ?? null, 'valid_until' => $now->copy()->addDays(15)->toDateString(),
                'items' => [$item(8, 20), $item(9, 30), $item(11, 24)]]);
            $q = $this->try('POST', 'quotations', ['customer_id' => $office, 'valid_until' => $now->copy()->addDays(7)->toDateString(), 'items' => [$item(9, 12), $item(10, 12)]]);
            if ($q) {
                $this->try('POST', "quotations/{$q['data']['id']}/sent");
                $this->try('POST', "quotations/{$q['data']['id']}/accepted");
            }
        }
        if ($hotel) {
            $q = $this->try('POST', 'quotations', ['customer_id' => $hotel, 'valid_until' => $now->copy()->addDays(7)->toDateString(), 'items' => [$item(0, 10), $item(1, 10)]]);
            if ($q) {
                $this->try('POST', "quotations/{$q['data']['id']}/sent");
                $this->try('POST', "quotations/{$q['data']['id']}/convert", ['complete' => true]);
            }
        }

        // Customer lists and campaigns.
        $vip = $this->try('POST', 'segments', ['name' => 'Regular shoppers', 'description' => 'Bought 4 or more times', 'filters' => ['min_orders' => 4]]);
        $this->try('POST', 'segments', ['name' => 'Not seen for 3 weeks', 'filters' => ['not_bought_days' => 21, 'min_orders' => 1, 'has_phone' => true]]);
        $this->try('POST', 'segments', ['name' => 'Owe us money', 'filters' => ['owes' => true]]);
        $coupons = collect($this->api('GET', 'coupons?all=1')['data'])->keyBy('code');
        $sent = $this->try('POST', 'campaigns', ['name' => 'Eid offer to regular shoppers', 'channel' => 'sms', 'segment_id' => $vip['data']['id'] ?? null,
            'coupon_id' => $coupons['EID500']['id'] ?? null, 'message' => 'Eid Mubarak from Rahim Traders! 500 taka off orders over 5,000 with code EID500.']);
        if ($sent) {
            $this->try('POST', "campaigns/{$sent['data']['id']}/send");
        }
        $this->try('POST', 'campaigns', ['name' => 'Welcome back offer', 'channel' => 'sms', 'coupon_id' => $coupons['WELCOME10']['id'] ?? null,
            'message' => 'We miss you! 10% off your next visit with code WELCOME10.']);
    }

    /** Projects and tasks, notices, a meetings calendar, holidays, office assets, documents and a shift roster. */
    private function seedOffice(string $tz, array $trade): void
    {
        $now = Carbon::now($tz);
        $day = fn (int $offset) => $now->copy()->addDays($offset)->toDateString();
        $team = collect($this->api('GET', 'team')['data'])->keyBy('first_name');
        $uid = fn (string $first) => $team[$first]['id'] ?? null;
        $owner = $this->api('GET', 'auth/me')['data']['id'] ?? null;
        $karim = $uid('Karim');
        $rubina = $uid('Rubina');

        // Projects with a team and a board of tasks in every stage.
        $fitOut = $this->try('POST', 'projects', [
            'name' => 'Mirpur branch fit-out', 'code' => 'MIR', 'status' => 'active', 'color' => '#2563eb', 'budget' => 850000,
            'start_date' => $day(-30), 'due_date' => $day(25), 'member_ids' => array_values(array_filter([$karim, $rubina])),
            'description' => "Shelving, cold room and POS counters for the new Mirpur shop.\nOpening target: end of next month.",
        ])['data']['id'] ?? null;
        $count = $this->try('POST', 'projects', [
            'name' => 'Year-end stock count', 'code' => 'YESC', 'status' => 'active', 'color' => '#0d9488',
            'start_date' => $day(-5), 'due_date' => $now->copy()->endOfMonth()->toDateString(), 'member_ids' => array_values(array_filter([$rubina])),
            'description' => 'Count every shelf in all three branches and post the differences before the books close.',
        ])['data']['id'] ?? null;
        $web = $this->try('POST', 'projects', [
            'name' => 'Online orders for trade customers', 'status' => 'planning', 'color' => '#9333ea', 'budget' => 120000,
            'customer_id' => $trade[1] ?? null, 'due_date' => $day(75),
            'description' => 'Let café and hotel accounts order from a phone and pay on their usual terms.',
        ])['data']['id'] ?? null;

        // [project, title, status, priority, assignee, due in days, estimate h, checklist]
        $tasks = [];
        foreach ([
            [$fitOut, 'Sign the shop lease', 'done', 'high', $owner, -20, 2, ['Read the draft', 'Agree rent-free month', 'Sign and pay deposit']],
            [$fitOut, 'Order shelving from supplier', 'done', 'normal', $owner, -12, 3, []],
            [$fitOut, 'Install cold room', 'doing', 'urgent', $owner, 6, 16, ['Electric line to 3-phase', 'Unit delivered', 'Test at 4°C for a day']],
            [$fitOut, 'Set up two POS counters', 'todo', 'high', $karim, 14, 6, ['Printers and cash drawers', 'Install BOS on both', 'Test a sale']],
            [$fitOut, 'Hire two cashiers', 'review', 'normal', $owner, 9, 8, ['Post the job', 'Interview shortlist', 'Offer letters']],
            [$fitOut, 'Trade licence for Mirpur', 'todo', 'urgent', $owner, -3, 3, []],
            [$fitOut, 'Opening day offer', 'todo', 'low', $karim, 22, 2, []],
            [$count, 'Print count sheets', 'done', 'normal', $rubina, -2, 1, []],
            [$count, 'Count Gulshan shelves', 'doing', 'high', $rubina, 2, 10, ['Groceries', 'Beverages', 'Snacks', 'Personal care', 'Household']],
            [$count, 'Count Chattogram stock', 'todo', 'high', $owner, 5, 8, []],
            [$count, 'Post stock differences', 'todo', 'normal', $rubina, 10, 3, []],
            [$web, 'List what trade customers order most', 'todo', 'normal', $owner, 20, 4, []],
            [null, 'Renew fire safety certificate', 'todo', 'high', $owner, -1, 1, []],
            [null, 'Send December VAT return', 'review', 'urgent', $rubina, 4, 3, ['Collect sales summary', 'Collect purchase bills', 'Submit online']],
        ] as [$project, $title, $status, $priority, $assignee, $due, $estimate, $checklist]) {
            $task = $this->try('POST', 'tasks', array_filter([
                'project_id' => $project, 'title' => $title, 'priority' => $priority, 'assignee_id' => $assignee,
                'due_date' => $day($due), 'estimate_hours' => $estimate, 'checklist' => $checklist,
            ], fn ($v) => $v !== null && $v !== []));
            if (!$task) {
                continue;
            }
            $id = $task['data']['id'];
            $tasks[$title] = $id;
            if ($status !== 'todo') {
                $this->try('POST', "tasks/{$id}/move", ['status' => $status]);
            }
            // Tick off the first steps of tasks that are under way.
            $items = $checklist ? ($this->try('GET', "tasks/{$id}")['data']['checklist'] ?? []) : [];
            $done = $status === 'done' ? count($items) : ($status === 'todo' ? 0 : intdiv(count($items) + 1, 2));
            foreach (array_slice($items, 0, $done) as $item) {
                $this->try('PUT', "tasks/{$id}/checklist/{$item['id']}", ['done' => true]);
            }
        }
        foreach ([
            ['Install cold room', 'The electrician comes Sunday morning for the 3-phase line.'],
            ['Install cold room', 'Unit is in the Chattogram depot, delivery booked for Tuesday.'],
            ['Hire two cashiers', 'Shortlisted four. Interviews on Thursday at Gulshan.'],
            ['Trade licence for Mirpur', 'City office wants the lease copy and a photo of the sign board.'],
            ['Count Gulshan shelves', 'Groceries done, 3 bags of rice short. Checking the back store.'],
            ['Send December VAT return', 'Draft ready, please check the purchase bills before I submit.'],
        ] as [$title, $body]) {
            if (isset($tasks[$title])) {
                $this->try('POST', "tasks/{$tasks[$title]}/comments", ['body' => $body]);
            }
        }
        foreach ([
            ['Sign the shop lease', -21, 90, 'Meeting with the landlord'], ['Order shelving from supplier', -13, 150, 'Compared three quotes'],
            ['Install cold room', -4, 120, 'Site visit with the installer'], ['Install cold room', -1, 75, null],
            ['Hire two cashiers', -2, 180, 'Read applications'], ['Count Chattogram stock', 0, 45, 'Planned the count with the branch'],
            ['List what trade customers order most', -3, 60, null], ['Renew fire safety certificate', -6, 30, 'Called the fire service office'],
        ] as [$title, $offset, $minutes, $note]) {
            if (isset($tasks[$title])) {
                $this->try('POST', "tasks/{$tasks[$title]}/time", array_filter(['date' => $day($offset), 'minutes' => $minutes, 'note' => $note]));
            }
        }

        // Public holidays.
        $year = $now->year;
        foreach ([
            ["{$year}-12-16", 'Victory Day'], ["{$year}-12-25", 'Christmas Day'],
            [($year + 1) . '-02-21', 'International Mother Language Day'], [($year + 1) . '-03-26', 'Independence Day'], [($year + 1) . '-05-01', 'May Day'],
        ] as [$date, $name]) {
            $this->try('POST', 'holidays', ['date' => $date, 'name' => $name]);
        }

        // Notice board.
        $depts = collect($this->api('GET', 'departments?all=1')['data'])->keyBy('name');
        $branches = collect($this->api('GET', 'branches?all=1')['data'])->keyBy('code');
        foreach ([
            ['Office hours over the new year', "We close at 4pm on 31 December and open as usual on 1 January.\nThe Chattogram branch stays open until 6pm both days.", 'all', null, null, true],
            ['Year-end stock count on the 29th', "All three shops count stock on the 29th after closing. Sheets are at each counter.\nPlease stay one hour after your shift; it is paid as overtime.", 'all', null, null, false],
            ['New cashier targets', 'From next month the daily basket target is 450 taka. Commission stays at 1.5%.', 'department', $depts['Sales']['id'] ?? null, null, false],
            ['Chattogram: water supply off on Sunday', 'The building cuts the water from 10am to 2pm. Fill the store tank on Saturday night.', 'branch', null, $branches['CTG']['id'] ?? null, false],
        ] as [$title, $body, $audience, $dept, $branch, $pinned]) {
            $this->try('POST', 'notices', array_filter(['title' => $title, 'body' => $body, 'audience' => $audience, 'department_id' => $dept, 'branch_id' => $branch, 'pinned' => $pinned], fn ($v) => $v !== null));
        }

        // Meetings and company events.
        // Timed events are stored in UTC; all-day ones keep their calendar date.
        $at = fn (int $offset, string $time) => $now->copy()->addDays($offset)->setTimeFromTimeString($time)->utc()->format('Y-m-d H:i');
        $on = fn (int $offset, string $time) => $now->copy()->addDays($offset)->format('Y-m-d') . ' ' . $time;
        foreach ([
            ['Weekly sales review', 'meeting', $at(1, '10:00'), $at(1, '11:00'), 'Gulshan board room', [$karim, $rubina], false],
            ['Mirpur fit-out check-in', 'meeting', $at(3, '15:00'), $at(3, '15:45'), 'Mirpur site', [$karim], false],
            ['Year-end books with the auditor', 'meeting', $at(8, '11:00'), $at(8, '13:00'), 'Video call', [$rubina], false],
            ['Staff year-end dinner', 'event', $on(9, '00:00'), $on(9, '23:59'), 'Kacchi Bhai, Gulshan', [], true],
            ['Supplier payment day', 'reminder', $on(5, '00:00'), $on(5, '23:59'), null, [], true],
            ['Monthly sales review', 'meeting', $at(-6, '10:00'), $at(-6, '11:30'), 'Gulshan board room', [$karim, $rubina], false],
        ] as [$title, $kind, $from, $to, $where, $people, $allDay]) {
            $this->try('POST', 'events', array_filter(['title' => $title, 'kind' => $kind, 'starts_at' => $from, 'ends_at' => $to, 'all_day' => $allDay,
                'location' => $where, 'attendee_ids' => array_values(array_filter($people))], fn ($v) => $v !== null && $v !== []));
        }

        // Someone on approved leave this week, so the calendar shows it.
        $employees = collect($this->api('GET', 'employees?per_page=100')['data'])->keyBy('employee_code');
        if (isset($employees['E-004'])) {
            $start = $now->copy()->addDays(3);
            while ($start->isFriday() || $start->isSaturday()) {
                $start->addDay();
            }
            $leave = $this->try('POST', 'leave-requests', ['employee_id' => $employees['E-004']['id'], 'type' => 'sick',
                'start_date' => $start->toDateString(), 'end_date' => $start->toDateString(), 'reason' => 'Dentist appointment']);
            if ($leave) {
                $this->try('POST', "leave-requests/{$leave['data']['id']}/approve");
            }
        }

        // Office assets: one month of depreciation already posted, a laptop with staff, one in repair.
        $assets = [];
        foreach ([
            ['Dell Latitude 5440 laptop', 'Laptop', 'DL5440-8821', -8, 98000, 8000, 36, 'Gulshan office'],
            ['HP LaserJet printer', 'Printer', 'HPLJ-M211', -10, 28500, 2500, 48, 'Gulshan office'],
            ['Walk-in cold room (2 ton)', 'Equipment', null, -14, 420000, 40000, 120, 'Gulshan back store'],
            ['Toyota HiAce delivery van', 'Vehicle', 'DHAKA-METRO-CHA-11-4521', -20, 3200000, 800000, 96, 'Gulshan parking'],
            ['POS terminal with cash drawer', 'POS hardware', 'POS-GUL-02', -6, 45000, 5000, 60, 'Gulshan counter 2'],
            ['Office chairs (set of 6)', 'Furniture', null, -9, 36000, 0, 60, 'Gulshan office'],
        ] as [$name, $category, $serial, $monthsAgo, $cost, $salvage, $life, $where]) {
            $asset = $this->try('POST', 'assets', array_filter([
                'name' => $name, 'category' => $category, 'serial_number' => $serial, 'location' => $where,
                'purchase_date' => $now->copy()->addMonths($monthsAgo)->startOfMonth()->addDays(4)->toDateString(),
                'cost' => $cost, 'salvage_value' => $salvage, 'useful_life_months' => $life, 'paid_from' => 'opening',
            ], fn ($v) => $v !== null));
            if ($asset) {
                $assets[$category] = $asset['data']['id'];
            }
        }
        $this->try('POST', 'assets/depreciation', ['period' => $now->copy()->subMonthNoOverflow()->format('Y-m')]);
        if (isset($assets['Laptop'], $employees['E-005'])) {
            $this->try('POST', "assets/{$assets['Laptop']}/assign", ['employee_id' => $employees['E-005']['id'], 'date' => $day(-40), 'condition' => 'New, in box']);
        }
        if (isset($assets['Printer'])) {
            $this->try('POST', "assets/{$assets['Printer']}/maintenance", ['date' => $day(-15), 'description' => 'New drum unit', 'vendor' => 'Computer Village, IDB', 'cost' => 2200, 'paid_from' => 'cash', 'back_in_store' => false]);
            if (isset($employees['E-004'])) {
                $this->try('POST', "assets/{$assets['Printer']}/assign", ['employee_id' => $employees['E-004']['id'], 'date' => $day(-30)]);
                $this->try('POST', "assets/{$assets['Printer']}/return", ['date' => $day(-1), 'condition' => 'Paper jams often', 'status' => 'repair']);
            }
        }

        // Document folders with a few files.
        $policies = $this->try('POST', 'document-folders', ['name' => 'Company policies'])['data']['id'] ?? null;
        $hrFolder = $this->try('POST', 'document-folders', ['name' => 'HR and salaries', 'roles' => ['business_admin', 'hr_manager', 'accountant']])['data']['id'] ?? null;
        $this->try('POST', 'document-folders', ['name' => 'Supplier contracts']);
        $business = \App\Models\Business::find($this->headers['X-Business-ID']);
        if ($business && $owner) {
            foreach ([
                [$policies, 'Staff handbook.txt', "Rahim Traders staff handbook\n\n1. Shop hours are 9am to 10pm, Friday 3pm to 10pm.\n2. Cash drawers are counted at every shift change.\n3. Leave is asked for in BOS at least two days ahead.\n"],
                [$policies, 'Cash handling rules.txt', "Cash handling\n\nCount the drawer at the start and end of each shift.\nAny difference over 200 taka is written up and signed by the supervisor.\n"],
                [$hrFolder, 'Salary bands 2027.txt', "Salary bands\n\nCashier: 16,000 to 22,000\nStorekeeper: 18,000 to 25,000\nAccountant: 28,000 to 40,000\nSupervisor: 35,000 to 50,000\n"],
            ] as [$folder, $name, $text]) {
                if (!$folder) {
                    continue;
                }
                $path = "documents/{$business->id}/" . \Illuminate\Support\Str::uuid() . '.txt';
                \Illuminate\Support\Facades\Storage::disk('local')->put($path, $text);
                \App\Models\Document::withoutGlobalScopes()->create(['tenant_id' => $business->tenant_id, 'business_id' => $business->id, 'folder_id' => $folder,
                    'name' => $name, 'path' => $path, 'mime' => 'text/plain', 'size' => strlen($text), 'uploaded_by' => $owner]);
            }
        }

        // Shift times and a roster for this week and next.
        $morning = $this->try('POST', 'shifts', ['name' => 'Morning', 'start_time' => '09:00', 'end_time' => '16:00', 'break_minutes' => 30, 'color' => '#2563eb'])['data']['id'] ?? null;
        $evening = $this->try('POST', 'shifts', ['name' => 'Evening', 'start_time' => '15:00', 'end_time' => '22:00', 'break_minutes' => 30, 'color' => '#9333ea'])['data']['id'] ?? null;
        $office = $this->try('POST', 'shifts', ['name' => 'Office', 'start_time' => '09:30', 'end_time' => '18:00', 'break_minutes' => 60, 'color' => '#0d9488'])['data']['id'] ?? null;
        if ($morning && $evening && $office) {
            $plan = ['E-001' => [$morning, $evening], 'E-002' => [$evening, $morning], 'E-003' => [$morning, $morning], 'E-004' => [$office, $office], 'E-005' => [$office, $evening]];
            $cells = [];
            $monday = $now->copy()->startOfWeek(Carbon::MONDAY);
            for ($i = 0; $i < 14; $i++) {
                $date = $monday->copy()->addDays($i);
                if ($date->isFriday()) {
                    continue; // the shops' weekly day off
                }
                foreach ($plan as $code => [$weekOne, $weekTwo]) {
                    if (isset($employees[$code])) {
                        $cells[] = ['employee_id' => $employees[$code]['id'], 'date' => $date->toDateString(), 'shift_id' => $i < 7 ? $weekOne : $weekTwo];
                    }
                }
            }
            $this->try('PUT', 'roster', ['cells' => $cells]);
        }
    }

    /** A couple of walk-in sales at the current time, so "today" fills up during the day. */
    /**
     * Support desk: categories, two weeks of customer tickets in every state
     * (some answered late, two late right now) and requests from staff.
     */
    /** Two more businesses under the same owner: a restaurant and a salon, each switched on by its type. */
    private function seedTypePacks(string $tz): void
    {
        $resume = Carbon::now();
        $base = $this->realNow->copy();
        $at = fn (float $hoursAgo) => Carbon::setTestNow($base->copy()->subMinutes((int) round($hoursAgo * 60)));
        $shop = $this->headers['X-Business-ID'];
        $roles = null;
        $role = function (string $slug) use (&$roles) {
            $roles ??= collect($this->api('GET', 'roles?per_page=100')['data']);
            return $roles->firstWhere('slug', $slug)['id'] ?? null;
        };
        $hire = function (string $name, string $email, string $slug) use ($role): ?int {
            $this->try('POST', 'users', ['name' => $name, 'email' => $email, 'password' => bin2hex(random_bytes(12)), 'role_id' => $role($slug)]);
            return User::where('email', $email)->value('id');
        };

        // ---------- Rahim Kitchen: tables, a menu with add-ons, tabs through the day ----------
        $at(30);
        $kitchen = $this->api('POST', 'businesses', [
            'name' => 'Rahim Kitchen', 'legal_name' => 'Rahim Kitchen', 'business_types' => ['restaurant'],
            'country' => 'BD', 'currency' => 'BDT', 'timezone' => $tz, 'phone' => '+880 1700-000033',
        ])['data']['id'];
        $this->headers['X-Business-ID'] = (string) $kitchen;
        $roles = null;
        $jamal = $hire('Jamal Hossain', 'jamal@rahimkitchen.test', 'waiter');
        $hire('Babul Mia', 'babul@rahimkitchen.test', 'kitchen_staff');

        foreach ([['T1', 'Main hall', 2], ['T2', 'Main hall', 4], ['T3', 'Main hall', 4], ['T4', 'Main hall', 6], ['T5', 'Main hall', 2], ['T6', 'Main hall', 8],
                  ['R1', 'Rooftop', 4], ['R2', 'Rooftop', 4], ['R3', 'Rooftop', 6]] as $i => [$name, $area, $seats]) {
            $tables[$name] = $this->api('POST', 'dining-tables', ['name' => $name, 'area' => $area, 'seats' => $seats, 'position' => $i])['data']['id'];
        }
        $cats = [];
        foreach (['Rice and biryani', 'Curries', 'Snacks', 'Drinks', 'Desserts'] as $c) {
            $cats[$c] = $this->api('POST', 'categories', ['name' => $c])['data']['id'];
        }
        // [name, sku, category, cost, price, add-ons]
        $menu = [];
        foreach ([
            ['Kacchi Biryani', 'KACCHI', 'Rice and biryani', 190, 320, [['Extra mutton', 120], ['Borhani', 40], ['Egg', 20]]],
            ['Chicken Biryani', 'CHK-BIR', 'Rice and biryani', 130, 240, [['Extra chicken', 80], ['Egg', 20]]],
            ['Plain Polao', 'POLAO', 'Rice and biryani', 40, 90, []],
            ['Beef Bhuna', 'BEEF-BH', 'Curries', 160, 280, [['Extra spicy', 0], ['Naan', 30]]],
            ['Chicken Roast', 'CHK-RST', 'Curries', 110, 210, []],
            ['Mixed Vegetables', 'VEG-MIX', 'Curries', 45, 120, []],
            ['Beef Chap', 'BEEF-CHAP', 'Snacks', 120, 220, [['Naan', 30], ['Extra salad', 15]]],
            ['Chicken Fry (2 pc)', 'CHK-FRY', 'Snacks', 90, 180, [['Cheese dip', 30]]],
            ['Lemon Mint', 'LEM-MINT', 'Drinks', 25, 90, [['Less sugar', 0]]],
            ['Borhani', 'BORHANI', 'Drinks', 20, 70, []],
            ['Mineral Water', 'WATER', 'Drinks', 12, 25, []],
            ['Firni', 'FIRNI', 'Desserts', 25, 80, []],
            ['Mishti Doi', 'DOI', 'Desserts', 30, 90, []],
        ] as [$name, $sku, $cat, $cost, $price, $opts]) {
            $menu[$sku] = $this->api('POST', 'products', [
                'name' => $name, 'sku' => $sku, 'category_id' => $cats[$cat], 'cost_price' => $cost, 'sell_price' => $price,
                'tax_rate' => 5, 'track_stock' => false, 'options' => array_map(fn ($o) => ['name' => $o[0], 'price' => $o[1]], $opts),
            ])['data']['id'];
        }
        $dish = fn (string $sku, float $qty = 1, array $opts = [], ?string $note = null) => ['product_id' => $menu[$sku], 'quantity' => $qty, 'options' => $opts, 'note' => $note];
        $methods = ['cash', 'cash', 'card', 'mobile'];

        // Earlier today: tables that came, ate and paid.
        foreach ([
            [6.5, 'T2', 3, [['KACCHI', 2, ['Borhani']], ['CHK-FRY', 1], ['LEM-MINT', 3]]],
            [6.0, 'R1', 4, [['CHK-BIR', 3], ['BEEF-BH', 1], ['WATER', 2], ['FIRNI', 4]]],
            [5.2, 'T5', 2, [['BEEF-CHAP', 2, ['Naan']], ['BORHANI', 2]]],
            [4.5, 'T6', 7, [['KACCHI', 5, ['Egg']], ['CHK-RST', 2], ['VEG-MIX', 1], ['BORHANI', 7], ['DOI', 5]]],
            [3.8, null, 1, [['CHK-BIR', 2], ['WATER', 1]], 'Phone order: Rafi'],
            [3.0, 'T3', 4, [['POLAO', 2], ['BEEF-BH', 2, ['Extra spicy']], ['LEM-MINT', 4]], null, true],
        ] as $i => $row) {
            [$ago, $table, $guests, $lines] = $row;
            $at($ago);
            $tab = $this->try('POST', 'tabs', ['table_id' => $table ? $tables[$table] : null, 'guests' => $guests, 'label' => $row[4] ?? null, 'waiter_id' => $jamal])['data']['id'] ?? null;
            if (!$tab) {
                continue;
            }
            $this->try('POST', "tabs/{$tab}/items", ['items' => array_map(fn ($l) => $dish($l[0], $l[1], $l[2] ?? []), $lines), 'send' => true]);
            $items = $this->try('GET', "tabs/{$tab}")['data']['items'] ?? [];
            $at($ago - 0.3);
            foreach ($items as $item) {
                $this->try('PUT', "tab-items/{$item['id']}/status", ['status' => 'ready']);
            }
            $at($ago - 0.4);
            foreach ($items as $item) {
                $this->try('PUT', "tab-items/{$item['id']}/status", ['status' => 'served']);
            }
            $at($ago - 1.1);
            if (!empty($row[5])) { // Split: two friends pay for their own plates.
                $first = array_slice(array_column($items, 'id'), 0, 2);
                $this->try('POST', "tabs/{$tab}/pay", ['item_ids' => $first, 'method' => 'mobile']);
            }
            $this->try('POST', "tabs/{$tab}/pay", ['method' => $methods[$i % 4]]);
        }

        // Right now: busy tables at every stage, so the floor and kitchen have something to show.
        foreach ([
            [1.1, 'T1', 2, [['BEEF-CHAP', 2, ['Naan']], ['LEM-MINT', 2]], 'served'],
            [0.7, 'T4', 5, [['KACCHI', 3, ['Extra mutton']], ['CHK-BIR', 2], ['BORHANI', 5]], 'ready'],
            [0.45, 'R2', 4, [['BEEF-BH', 2], ['POLAO', 3], ['CHK-FRY', 1, ['Cheese dip']]], 'preparing'],
            [0.2, 'T2', 3, [['CHK-BIR', 2, [], 'Less spicy'], ['VEG-MIX', 1], ['WATER', 3]], 'sent'],
            [0.15, null, 1, [['KACCHI', 1, ['Egg']], ['FIRNI', 1]], 'sent', 'Pick-up 8pm: Nadia'],
            [0.05, 'R3', 6, [['CHK-RST', 2], ['VEG-MIX', 1]], 'new'],
        ] as $row) {
            [$ago, $table, $guests, $lines, $stage] = $row;
            $at($ago);
            $tab = $this->try('POST', 'tabs', ['table_id' => $table ? $tables[$table] : null, 'guests' => $guests, 'label' => $row[5] ?? null, 'waiter_id' => $jamal])['data']['id'] ?? null;
            if (!$tab) {
                continue;
            }
            $this->try('POST', "tabs/{$tab}/items", ['items' => array_map(fn ($l) => $dish($l[0], $l[1], $l[2] ?? [], $l[3] ?? null), $lines), 'send' => $stage !== 'new']);
            $steps = ['preparing' => ['preparing'], 'ready' => ['preparing', 'ready'], 'served' => ['preparing', 'ready', 'served']][$stage] ?? [];
            foreach ($steps as $n => $status) {
                $at($ago - 0.1 * ($n + 1));
                foreach ($this->try('GET', "tabs/{$tab}")['data']['items'] ?? [] as $item) {
                    $this->try('PUT', "tab-items/{$item['id']}/status", ['status' => $status]);
                }
            }
        }

        // ---------- Glow Salon: services with durations, three people taking bookings ----------
        $at(30);
        $salon = $this->api('POST', 'businesses', [
            'name' => 'Glow Salon', 'legal_name' => 'Glow Salon & Spa', 'business_types' => ['service', 'retail'],
            'country' => 'BD', 'currency' => 'BDT', 'timezone' => $tz, 'phone' => '+880 1700-000044',
        ])['data']['id'];
        $this->headers['X-Business-ID'] = (string) $salon;
        $roles = null;
        $staff = ['Mitu' => $hire('Mitu Akter', 'mitu@glowsalon.test', 'service_staff'), 'Sabbir' => $hire('Sabbir Ahmed', 'sabbir@glowsalon.test', 'service_staff')];
        $staff['Rina'] = $hire('Rina Das', 'rina@glowsalon.test', 'receptionist');
        $this->try('PUT', 'appointments/settings', ['opens' => '10:00', 'closes' => '20:00', 'staff_ids' => [$staff['Mitu'], $staff['Sabbir']]]);

        $cat = $this->api('POST', 'categories', ['name' => 'Services'])['data']['id'];
        $shelf = $this->api('POST', 'categories', ['name' => 'Hair and skin care'])['data']['id'];
        $svc = [];
        foreach ([['Haircut', 'SV-CUT', 30, 400], ['Hair colour', 'SV-COLOR', 90, 2500], ['Facial', 'SV-FACIAL', 60, 1500],
                  ['Beard trim', 'SV-BEARD', 20, 250], ['Manicure', 'SV-MANI', 45, 900], ['Hair spa', 'SV-SPA', 60, 1800]] as [$name, $sku, $min, $price]) {
            $svc[$sku] = $this->api('POST', 'products', ['name' => $name, 'sku' => $sku, 'type' => 'service', 'category_id' => $cat, 'sell_price' => $price, 'duration_minutes' => $min])['data']['id'];
        }
        $retail = [];
        foreach ([['Argan Hair Oil', 'GL-OIL', 420, 650], ['Herbal Shampoo', 'GL-SHMP', 260, 420]] as [$name, $sku, $cost, $price]) {
            $retail[$sku] = $this->api('POST', 'products', ['name' => $name, 'sku' => $sku, 'category_id' => $shelf, 'cost_price' => $cost, 'sell_price' => $price, 'opening_stock' => 24])['data']['id'];
        }
        $clients = [];
        foreach ([['Nabila Rahman', '+880 1711-200001'], ['Tasnim Chowdhury', '+880 1711-200002'], ['Imran Kabir', '+880 1711-200003'], ['Sadia Haque', '+880 1711-200004']] as [$n, $p]) {
            $clients[] = $this->try('POST', 'customers', ['name' => $n, 'phone' => $p])['data']['id'] ?? null;
        }

        // Today's book in local time; the morning is done, the afternoon is still coming.
        $local = $base->copy()->setTimezone($tz);
        $slot = fn (int $dayOffset, string $hm) => $local->copy()->addDays($dayOffset)->setTimeFromTimeString($hm)->utc()->toIso8601String();
        // [day, time, staff, service, client index or walk-in name, outcome]
        foreach ([
            [0, '10:00', 'Mitu', 'SV-FACIAL', 0, 'paid'], [0, '10:30', 'Sabbir', 'SV-CUT', 2, 'paid'], [0, '11:00', 'Sabbir', 'SV-BEARD', 'Walk-in: Fahim', 'paid'],
            [0, '11:30', 'Mitu', 'SV-COLOR', 1, 'paid'], [0, '13:00', 'Sabbir', 'SV-CUT', 'Walk-in: Arman', 'no_show'],
            [0, '15:00', 'Mitu', 'SV-MANI', 3, 'confirmed'], [0, '16:00', 'Sabbir', 'SV-SPA', 0, 'booked'], [0, '17:30', 'Mitu', 'SV-CUT', 'Walk-in: Lamia', 'booked'],
            [0, '18:00', 'Sabbir', 'SV-BEARD', 2, 'booked'],
            [1, '11:00', 'Mitu', 'SV-FACIAL', 1, 'booked'], [1, '12:00', 'Sabbir', 'SV-COLOR', 3, 'booked'], [1, '16:30', 'Mitu', 'SV-SPA', 'Walk-in: Joya', 'booked'],
        ] as [$day, $time, $who, $service, $client, $outcome]) {
            $starts = $slot($day, $time);
            if ($day === 0 && Carbon::parse($starts)->isAfter($base) && in_array($outcome, ['paid', 'no_show'], true)) {
                $outcome = 'booked'; // Early in the morning nothing has happened yet.
            }
            Carbon::setTestNow(Carbon::parse($starts)->min($base)->subHours(20));
            $booking = $this->try('POST', 'appointments', array_filter([
                'product_id' => $svc[$service], 'staff_id' => $staff[$who], 'starts_at' => $starts, 'status' => $outcome === 'confirmed' ? 'confirmed' : 'booked',
                'customer_id' => is_int($client) ? $clients[$client] : null, 'contact_name' => is_string($client) ? substr($client, 9) : null,
            ], fn ($v) => $v !== null))['data']['id'] ?? null;
            if (!$booking) {
                continue;
            }
            Carbon::setTestNow(Carbon::parse($starts)->addMinutes(50)->min($base));
            if ($outcome === 'paid') {
                $this->try('PUT', "appointments/{$booking}", ['status' => 'arrived']);
                $extra = $service === 'SV-COLOR' ? [['product_id' => $retail['GL-SHMP'], 'quantity' => 1]] : [];
                $this->try('POST', "appointments/{$booking}/checkout", ['items' => $extra, 'method' => is_int($client) ? 'card' : 'cash']);
            } elseif ($outcome === 'no_show') {
                $this->try('PUT', "appointments/{$booking}", ['status' => 'no_show']);
            }
        }

        $this->headers['X-Business-ID'] = (string) $shop;
        Carbon::setTestNow($resume);
    }

    /** Rahim Foods, a bakery factory: materials, three recipes, three weeks of runs and sales to dealers. */
    private function seedFactory(string $tz): void
    {
        $resume = Carbon::now();
        $shop = $this->headers['X-Business-ID'];
        $at = fn (float $daysAgo) => Carbon::setTestNow($this->realNow->copy()->subMinutes((int) round($daysAgo * 1440)));
        $day = fn (int $offset) => $this->realNow->copy()->setTimezone($tz)->addDays($offset)->toDateString();

        $at(22);
        $this->headers['X-Business-ID'] = (string) $this->api('POST', 'businesses', [
            'name' => 'Rahim Foods', 'legal_name' => 'Rahim Foods Ltd.', 'business_types' => ['manufacturing'],
            'country' => 'BD', 'currency' => 'BDT', 'timezone' => $tz, 'phone' => '+880 1700-000055',
        ])['data']['id'];
        $selim = $this->hire('Selim Reza', 'selim@rahimfoods.test', 'production_manager');
        $driver = $this->hire('Kabir Hossain', 'kabir@rahimfoods.test', 'delivery_driver');

        $units = [];
        foreach ([['Kilogram', 'kg'], ['Piece', 'pc'], ['Pack', 'pk']] as [$n, $s]) {
            $units[$s] = $this->api('POST', 'units', ['name' => $n, 'short_name' => $s])['data']['id'];
        }
        $materials = $this->api('POST', 'categories', ['name' => 'Raw materials'])['data']['id'];
        $packing = $this->api('POST', 'categories', ['name' => 'Packaging'])['data']['id'];
        $finished = $this->api('POST', 'categories', ['name' => 'Finished goods'])['data']['id'];

        // [name, sku, category, unit, cost, price, opening stock, reorder level]; finished goods get their cost from production.
        $id = [];
        foreach ([
            ['Wheat flour', 'RM-FLOUR', $materials, 'kg', 48, 55, 900, 200],
            ['Sugar', 'RM-SUGAR', $materials, 'kg', 118, 130, 260, 60],
            ['Vegetable fat', 'RM-FAT', $materials, 'kg', 190, 210, 180, 40],
            ['Milk powder', 'RM-MILK', $materials, 'kg', 700, 760, 25, 8],
            ['Yeast', 'RM-YEAST', $materials, 'kg', 420, 460, 8, 2],
            ['Eggs', 'RM-EGG', $materials, 'pc', 11, 13, 720, 300],
            ['Printed wrapper', 'PK-WRAP', $packing, 'pc', 2.2, 3, 4500, 1000],
            ['Carton (20 packs)', 'PK-CARTON', $packing, 'pc', 28, 35, 260, 60],
            ['Butter Biscuit 200 g', 'FG-BISCUIT', $finished, 'pk', 0, 45, 0, 100],
            ['Toast Rusk 300 g', 'FG-RUSK', $finished, 'pk', 0, 50, 0, 80],
            ['Plain Cake 250 g', 'FG-CAKE', $finished, 'pk', 0, 85, 0, 50],
        ] as [$name, $sku, $cat, $unit, $cost, $price, $stock, $reorder]) {
            $id[$sku] = $this->api('POST', 'products', [
                'name' => $name, 'sku' => $sku, 'category_id' => $cat, 'unit_id' => $units[$unit],
                'cost_price' => $cost, 'sell_price' => $price, 'reorder_level' => $reorder, 'opening_stock' => $stock,
            ])['data']['id'];
        }
        $store = $this->api('GET', 'warehouses')['data'][0]['id'];

        // [product, name, packs per batch, labour and gas per batch, materials]
        $boms = [];
        foreach ([
            ['FG-BISCUIT', 'Butter biscuit, 200 packs', 200, 900, ['RM-FLOUR' => 22, 'RM-SUGAR' => 8, 'RM-FAT' => 6, 'RM-MILK' => 1.5, 'PK-WRAP' => 200, 'PK-CARTON' => 10]],
            ['FG-RUSK', 'Toast rusk, 120 packs', 120, 700, ['RM-FLOUR' => 30, 'RM-SUGAR' => 4, 'RM-FAT' => 2, 'RM-YEAST' => 0.5, 'PK-WRAP' => 120, 'PK-CARTON' => 6]],
            ['FG-CAKE', 'Plain cake, 80 packs', 80, 600, ['RM-FLOUR' => 10, 'RM-SUGAR' => 8, 'RM-FAT' => 5, 'RM-EGG' => 120, 'PK-WRAP' => 80, 'PK-CARTON' => 4]],
        ] as [$sku, $name, $output, $extra, $lines]) {
            $boms[$sku] = $this->api('POST', 'boms', [
                'product_id' => $id[$sku], 'name' => $name, 'output_quantity' => $output, 'extra_cost' => $extra,
                'lines' => collect($lines)->map(fn ($q, $m) => ['product_id' => $id[$m], 'quantity' => $q])->values()->all(),
            ])['data']['id'];
        }

        $dealers = [];
        foreach ([
            ['Mirpur General Store', '+880 1711-300101', 'House 14, Road 6, Mirpur 10, Dhaka'],
            ['New Market Traders', '+880 1811-300102', 'Shop 32, New Market, Dhaka'],
            ['Savar Bakery Point', '+880 1911-300103', 'Bus Stand Road, Savar'],
        ] as [$name, $phone, $address]) {
            $dealers[] = $this->api('POST', 'customers', ['name' => $name, 'phone' => $phone, 'address' => $address, 'customer_group' => 'Dealer', 'payment_terms_days' => 15])['data']['id'];
        }
        $this->api('POST', 'price-lists', ['name' => 'Dealer prices', 'customer_group' => 'Dealer', 'discount_percent' => 5, 'items' => [
            ['product_id' => $id['FG-BISCUIT'], 'price' => 40], ['product_id' => $id['FG-BISCUIT'], 'min_quantity' => 100, 'price' => 38],
            ['product_id' => $id['FG-RUSK'], 'price' => 45], ['product_id' => $id['FG-RUSK'], 'min_quantity' => 100, 'price' => 43],
        ]]);

        $accounts = collect($this->api('GET', 'accounts?all=1')['data'])->keyBy('code');
        $plan = fn (string $sku, int $packs, int $forDay, ?string $notes = null) => $this->try('POST', 'production', [
            'bom_id' => $boms[$sku], 'warehouse_id' => $store, 'quantity' => $packs, 'planned_for' => $day($forDay), 'assigned_to' => $selim, 'notes' => $notes,
        ])['data'] ?? null;

        // In date order: [days ago, 'run', product, planned, made, extra flour used] or [days ago, 'sale', dealer, packs, paid?]
        foreach ([
            [20, 'run', 'FG-BISCUIT', 400, 396, 0.8],
            [17, 'run', 'FG-RUSK', 240, 238, 0],
            [15, 'sale', 0, ['FG-BISCUIT' => 120, 'FG-RUSK' => 60], true],
            [13, 'run', 'FG-CAKE', 160, 158, 0.5],
            [10, 'run', 'FG-BISCUIT', 600, 594, 1.5],
            [8, 'sale', 1, ['FG-BISCUIT' => 300, 'FG-CAKE' => 60], true],
            [6, 'run', 'FG-RUSK', 360, 355, 1],
            [4, 'sale', 2, ['FG-BISCUIT' => 200, 'FG-RUSK' => 120], false],
            [3, 'run', 'FG-BISCUIT', 400, 400, 0],
            [1.2, 'run', 'FG-CAKE', 160, 157, 0.4],
        ] as $row) {
            if ($row[1] === 'sale') {
                [$ago, , $dealer, $packs, $paid] = $row;
                $at($ago);
                $order = $this->try('POST', 'orders', ['customer_id' => $dealers[$dealer], 'complete' => true,
                    'items' => collect($packs)->map(fn ($q, $sku) => ['product_id' => $id[$sku], 'quantity' => $q])->values()->all()]);
                if ($order && $paid) {
                    $at($ago - 1);
                    $this->try('POST', "orders/{$order['data']['id']}/payments", ['amount' => $order['data']['balance_due'], 'method' => 'bank']);
                }
                continue;
            }
            [$ago, , $sku, $planned, $made, $waste] = $row;
            $at($ago + 0.4);
            $run = $plan($sku, $planned, -(int) floor($ago));
            if (!$run) {
                continue;
            }
            $at($ago + 0.3);
            $this->try('POST', "production/{$run['id']}/start");
            $at($ago);
            $flour = collect($run['lines'])->firstWhere('product_id', $id['RM-FLOUR']);
            $this->try('POST', "production/{$run['id']}/complete", [
                'produced_quantity' => $made, 'lines' => [['id' => $flour['id'], 'used_quantity' => (float) $flour['quantity'] + $waste]],
            ]);
            // The wages and gas that the run's extra cost came from.
            $this->expense($accounts['6900']['id'], $accounts['1000']['id'], (float) $run['extra_cost'], 'Factory floor', "Wages and gas, {$run['number']}");
        }

        // Now: one run in the oven, one ready for tomorrow, and one that is short of eggs until the supplier comes.
        $at(0.15);
        $run = $plan('FG-BISCUIT', 400, 0);
        $at(0.1);
        if ($run) {
            $this->try('POST', "production/{$run['id']}/start");
        }
        $plan('FG-RUSK', 240, 1);
        $plan('FG-CAKE', 400, 2, 'Wedding order from New Market Traders. Waiting for eggs.');
        $eggs = $this->api('POST', 'suppliers', ['name' => 'Gazipur Poultry Farm', 'contact_person' => 'Nurul Huda', 'phone' => '+880 1711-300201', 'payment_terms_days' => 7])['data']['id'];
        $po = $this->try('POST', 'purchase-orders', ['supplier_id' => $eggs, 'expected_date' => $day(1), 'items' => [['product_id' => $id['RM-EGG'], 'quantity' => 900, 'unit_cost' => 11]]]);
        if ($po) {
            $this->try('POST', "purchase-orders/{$po['data']['id']}/approve");
        }

        // A dealer's order on its way from the factory.
        $order = $this->try('POST', 'orders', ['customer_id' => $dealers[0], 'complete' => true, 'items' => [
            ['product_id' => $id['FG-CAKE'], 'quantity' => 40], ['product_id' => $id['FG-RUSK'], 'quantity' => 100],
        ]]);
        if ($order) {
            $this->deliver(['order_id' => $order['data']['id'], 'area' => 'Mirpur', 'scheduled_for' => $day(0)], ['dispatched' => ['driver_id' => $driver, 'vehicle' => 'Pickup 1']]);
        }

        $this->headers['X-Business-ID'] = (string) $shop;
        Carbon::setTestNow($resume);
    }

    /** Rahim Distribution, a wholesaler: prices per customer group and a delivery board with something at every stage. */
    private function seedDistributor(string $tz): void
    {
        $resume = Carbon::now();
        $shop = $this->headers['X-Business-ID'];
        $at = fn (float $hoursAgo) => Carbon::setTestNow($this->realNow->copy()->subMinutes((int) round($hoursAgo * 60)));
        $day = fn (int $offset) => $this->realNow->copy()->setTimezone($tz)->addDays($offset)->toDateString();

        $at(24 * 12);
        $this->headers['X-Business-ID'] = (string) $this->api('POST', 'businesses', [
            'name' => 'Rahim Distribution', 'legal_name' => 'Rahim Distribution', 'business_types' => ['wholesale', 'b2b'],
            'country' => 'BD', 'currency' => 'BDT', 'timezone' => $tz, 'phone' => '+880 1700-000066',
        ])['data']['id'];
        $this->hire('Rana Sarker', 'rana@rahimdistribution.test', 'store_keeper');
        $jalal = $this->hire('Jalal Mia', 'jalal@rahimdistribution.test', 'delivery_driver');
        $monir = $this->hire('Monir Khan', 'monir@rahimdistribution.test', 'delivery_driver');

        $carton = $this->api('POST', 'units', ['name' => 'Carton', 'short_name' => 'ctn'])['data']['id'];
        $cats = [];
        foreach (['Food', 'Drinks', 'Home care'] as $c) {
            $cats[$c] = $this->api('POST', 'categories', ['name' => $c])['data']['id'];
        }
        // [name, sku, category, cost, price, opening stock, reorder level]
        $id = [];
        foreach ([
            ['Soybean Oil 1 L × 12', 'WS-OIL', 'Food', 1980, 2220, 160, 30],
            ['Instant Noodles × 48', 'WS-NOODLE', 'Food', 760, 900, 240, 40],
            ['Salt 1 kg × 25', 'WS-SALT', 'Food', 880, 980, 120, 25],
            ['Mineral Water 500 ml × 24', 'WS-WATER', 'Drinks', 290, 360, 400, 80],
            ['Mango Juice 250 ml × 24', 'WS-JUICE', 'Drinks', 520, 640, 180, 40],
            ['Toilet Soap 100 g × 72', 'WS-SOAP', 'Home care', 2650, 3050, 70, 15],
            ['Detergent 500 g × 24', 'WS-DETERGENT', 'Home care', 1450, 1700, 18, 20],
        ] as [$name, $sku, $cat, $cost, $price, $stock, $reorder]) {
            $id[$sku] = $this->api('POST', 'products', [
                'name' => $name, 'sku' => $sku, 'category_id' => $cats[$cat], 'unit_id' => $carton,
                'cost_price' => $cost, 'sell_price' => $price, 'reorder_level' => $reorder, 'opening_stock' => $stock,
            ])['data']['id'];
        }

        // [name, phone, address, group, credit days]
        $buyers = [];
        foreach ([
            ['Uttara Super Shop', '+880 1711-400101', 'Plot 7, Sector 4, Uttara, Dhaka', 'Dealer', 15],
            ['Banani Mart', '+880 1811-400102', 'House 21, Road 11, Banani, Dhaka', 'Dealer', 15],
            ['Tongi Wholesale Corner', '+880 1911-400103', 'Station Road, Tongi, Gazipur', 'Dealer', 30],
            ['Molla Store', '+880 1611-400104', '45 Shewrapara, Mirpur, Dhaka', 'Retailer', 0],
            ['Bhai Bhai Store', '+880 1511-400105', '12 Rampura Bazar, Dhaka', 'Retailer', 0],
            ['Shapla Confectionery', '+880 1711-400106', '8 Farmgate, Dhaka', 'Retailer', 0],
            ['Hotel Sea Pearl', '+880 1811-400107', '3 Motijheel, Dhaka', 'Hotel', 7],
        ] as [$name, $phone, $address, $group, $days]) {
            $buyers[$name] = $this->api('POST', 'customers', ['name' => $name, 'phone' => $phone, 'address' => $address, 'customer_group' => $group, 'payment_terms_days' => $days])['data']['id'];
        }

        $price = fn (string $sku, float $p, int $from = 1) => ['product_id' => $id[$sku], 'min_quantity' => $from, 'price' => $p];
        $this->api('POST', 'price-lists', ['name' => 'Dealer prices', 'customer_group' => 'Dealer', 'discount_percent' => 5, 'notes' => 'Agreed each January.', 'items' => [
            $price('WS-OIL', 2130), $price('WS-OIL', 2090, 10), $price('WS-OIL', 2060, 25),
            $price('WS-NOODLE', 840), $price('WS-NOODLE', 815, 20),
            $price('WS-WATER', 335), $price('WS-WATER', 318, 50),
        ]]);
        $this->api('POST', 'price-lists', ['name' => 'Corner shop prices', 'customer_group' => 'Retailer', 'discount_percent' => 2, 'items' => [
            $price('WS-NOODLE', 875), $price('WS-NOODLE', 860, 5), $price('WS-JUICE', 620),
        ]]);
        $this->api('POST', 'price-lists', ['name' => 'Ramadan offer', 'customer_group' => 'Hotel', 'discount_percent' => 8, 'active' => false, 'notes' => 'Switch on for Ramadan.']);

        // [hours ago, customer, area, cartons, paid up front, how far it got, driver, vehicle]
        foreach ([
            [220, 'Uttara Super Shop', 'Uttara', ['WS-OIL' => 12, 'WS-WATER' => 50], true, 'delivered', $jalal, 'Van 1'],
            [170, 'Molla Store', 'Mirpur', ['WS-NOODLE' => 5, 'WS-JUICE' => 4], false, 'delivered', $monir, 'Van 2'],
            [122, 'Tongi Wholesale Corner', 'Tongi', ['WS-OIL' => 25, 'WS-SALT' => 10], true, 'delivered', $jalal, 'Van 1'],
            [98, 'Hotel Sea Pearl', 'Motijheel', ['WS-WATER' => 30, 'WS-SOAP' => 2], true, 'delivered', $monir, 'Van 2'],
            [50, 'Banani Mart', 'Banani', ['WS-NOODLE' => 24, 'WS-JUICE' => 15], false, 'delivered', $jalal, 'Van 1'],
            [27, 'Shapla Confectionery', 'Farmgate', ['WS-JUICE' => 6, 'WS-WATER' => 10], false, 'failed', $monir, 'Van 2'],
            [7, 'Bhai Bhai Store', 'Rampura', ['WS-NOODLE' => 6, 'WS-DETERGENT' => 1], false, 'delivered', $monir, 'Van 2'],
            [6, 'Uttara Super Shop', 'Uttara', ['WS-SOAP' => 3, 'WS-OIL' => 10], true, 'delivered', $jalal, 'Van 1'],
            [4, 'Banani Mart', 'Banani', ['WS-OIL' => 15, 'WS-SALT' => 6], false, 'dispatched', $jalal, 'Van 1'],
            [3.5, 'Molla Store', 'Mirpur', ['WS-WATER' => 12, 'WS-NOODLE' => 3], false, 'dispatched', $monir, 'Van 2'],
            [2.5, 'Tongi Wholesale Corner', 'Tongi', ['WS-WATER' => 60, 'WS-JUICE' => 20], true, 'packed', $jalal, null],
            [1.5, 'Hotel Sea Pearl', 'Motijheel', ['WS-WATER' => 20], false, 'packed', null, null],
            [0.8, 'Bhai Bhai Store', 'Rampura', ['WS-SALT' => 2, 'WS-JUICE' => 3], false, 'pending', null, null],
            [0.3, 'Uttara Super Shop', 'Uttara', ['WS-NOODLE' => 30, 'WS-DETERGENT' => 4], false, 'pending', null, null],
        ] as [$ago, $buyer, $area, $cartons, $paid, $stage, $who, $vehicle]) {
            $at($ago);
            $order = $this->try('POST', 'orders', ['customer_id' => $buyers[$buyer], 'complete' => true,
                'items' => collect($cartons)->map(fn ($q, $sku) => ['product_id' => $id[$sku], 'quantity' => $q])->values()->all()])['data'] ?? null;
            if (!$order) {
                continue;
            }
            if ($paid) {
                $this->try('POST', "orders/{$order['id']}/payments", ['amount' => $order['balance_due'], 'method' => 'bank']);
            }
            $steps = ['packed' => []];
            if ($stage === 'pending') {
                $steps = [];
            } elseif ($stage !== 'packed') {
                $steps['dispatched'] = ['driver_id' => $who, 'vehicle' => $vehicle];
                if ($stage === 'delivered') {
                    $steps['delivered'] = ['collected_amount' => $paid ? 0 : $order['balance_due'], 'method' => 'cash', 'received_by' => 'Store manager'];
                } elseif ($stage === 'failed') {
                    $steps['failed'] = ['failure_reason' => 'Shop was closed; the owner asked for tomorrow morning.'];
                }
            }
            $this->deliver([
                'order_id' => $order['id'], 'area' => $area, 'driver_id' => $who,
                'scheduled_for' => Carbon::now($tz)->toDateString(),
            ], $steps);
        }

        // Not every run has an order behind it.
        $at(0.2);
        $this->deliver(['customer_id' => $buyers['Shapla Confectionery'], 'area' => 'Farmgate', 'scheduled_for' => $day(1), 'notes' => 'Display rack and sample packs.'], []);

        $this->headers['X-Business-ID'] = (string) $shop;
        Carbon::setTestNow($resume);
    }

    /** Create a delivery and move it along, half an hour a step. $steps: [status => extra data] */
    private function deliver(array $data, array $steps): void
    {
        $id = $this->try('POST', 'deliveries', $data)['data']['id'] ?? null;
        if (!$id) {
            return;
        }
        foreach ($steps as $status => $extra) {
            Carbon::setTestNow(Carbon::now()->addMinutes(30)->min($this->realNow));
            $this->try('POST', "deliveries/{$id}/status", ['status' => $status] + $extra);
        }
    }

    /** Add someone to the current business under a system role (random password: they only fill the screens). */
    private function hire(string $name, string $email, string $slug): ?int
    {
        $role = collect($this->api('GET', 'roles?per_page=100')['data'])->firstWhere('slug', $slug)['id'] ?? null;
        $this->try('POST', 'users', ['name' => $name, 'email' => $email, 'password' => bin2hex(random_bytes(12)), 'role_id' => $role]);
        return User::where('email', $email)->value('id');
    }

    private function seedSupport(string $tz, array $trade, array $shoppers): void
    {
        // Hours are counted back from the real clock, not from the last seeded sale.
        $resume = Carbon::now();
        $base = $this->realNow->copy();
        $business = \App\Models\Business::find($this->headers['X-Business-ID']);

        // Sumaiya answers tickets alongside her counter shifts.
        $roleId = collect($this->api('GET', 'roles?per_page=100')['data'])->firstWhere('slug', 'support_agent')['id'] ?? null;
        $this->try('POST', 'users', ['name' => 'Sumaiya Islam', 'email' => 'sumaiya@rahimtraders.test', 'password' => bin2hex(random_bytes(12)), 'role_id' => $roleId]);
        $login = function (string $email) use ($business): ?array {
            $user = User::where('email', $email)->first();
            if (!$user) {
                return null;
            }
            \App\Models\Employee::withoutGlobalScopes()->where('business_id', $business->id)->where('name', $user->name)->whereNull('user_id')->update(['user_id' => $user->id]);
            return ['Authorization' => 'Bearer ' . $user->createToken('demo-seed')->plainTextToken] + $this->headers;
        };
        $people = ['sumaiya' => $login('sumaiya@rahimtraders.test'), 'karim' => $login('karim@rahimtraders.test'), 'rubina' => $login('rubina@rahimtraders.test')];
        $team = collect($this->api('GET', 'team')['data'])->keyBy('first_name');
        $uid = fn (string $first) => $team[$first]['id'] ?? null;
        $owner = $this->api('GET', 'auth/me')['data']['id'] ?? null;

        $cat = [];
        foreach ([
            ['Delivery', false, 12, 'Sumaiya'], ['Returns and refunds', false, null, 'Sumaiya'], ['Product question', false, null, null],
            ['Billing and invoices', false, 24, 'Rahim'], ['IT and equipment', true, 8, null], ['Payslips and HR', true, 48, 'Rahim'], ['Office and supplies', true, null, null],
        ] as $i => [$name, $internal, $hours, $who]) {
            $cat[$name] = $this->try('POST', 'ticket-categories', ['name' => $name, 'internal' => $internal, 'sla_hours' => $hours,
                'default_assignee_id' => $who ? $uid($who) : null, 'position' => $i])['data']['id'] ?? null;
        }

        [$nusrat, $tanvir, $farhana, $mahmud, $shirin, $arif] = $shoppers + array_fill(0, 6, null);
        [$cafe, $office, $hotel] = $trade + [null, null, null];
        $orderOf = fn (?int $customer) => $customer ? ($this->try('GET', "orders?customer_id={$customer}&per_page=1")['data'][0]['id'] ?? null) : null;
        $at = fn (float $hoursAgo) => Carbon::setTestNow($base->copy()->subMinutes((int) round($hoursAgo * 60)));

        // [opened hours ago, by, ticket, steps: [hours ago, who, action, value]]
        $tickets = [
            [12 * 24, 'sumaiya', ['subject' => 'Wrong brand of soybean oil delivered', 'category_id' => $cat['Delivery'], 'priority' => 'high', 'channel' => 'phone', 'customer_id' => $hotel,
                'description' => 'Ordered Teer 5L, got Rupchanda. Kitchen needs Teer for the recipe.'], [
                [12 * 24 - 2, 'sumaiya', 'reply', 'Sorry about that. We will swap all 6 bottles on the next delivery run.'],
                [12 * 24 - 15, 'sumaiya', 'status', 'resolved'], [11 * 24, 'sumaiya', 'status', 'closed'],
            ]],
            [9 * 24, null, ['subject' => 'Card machine charged twice', 'category_id' => $cat['Billing and invoices'], 'priority' => 'high', 'channel' => 'walk_in',
                'contact_name' => 'Shirin Sultana', 'contact_phone' => '+880 1511-100205', 'customer_id' => $shirin, 'order_id' => $orderOf($shirin),
                'description' => 'Two charges of 1,240 taka on her bank SMS for one purchase.'], [
                [9 * 24 - 1, null, 'note', 'Bank settlement shows only one charge. The second is a pending hold.'],
                [9 * 24 - 1.5, null, 'reply', 'Called her: the second amount is a hold and drops off in 3 working days. Will check again Thursday.'],
                [9 * 24 - 3, null, 'status', 'pending'], [8 * 24, null, 'status', 'resolved'],
            ]],
            [4 * 24, 'sumaiya', ['subject' => 'Cracked eggs in two trays', 'category_id' => $cat['Returns and refunds'], 'priority' => 'normal', 'channel' => 'walk_in',
                'customer_id' => $tanvir, 'order_id' => $orderOf($tanvir)], [
                [4 * 24 - 0.3, 'sumaiya', 'reply', 'Replaced both trays at the counter.'], [4 * 24 - 0.4, 'sumaiya', 'status', 'resolved'],
            ]],
            [3 * 24, null, ['subject' => 'Invoice shows 20 bottles of oil, we got 12', 'category_id' => $cat['Billing and invoices'], 'priority' => 'normal', 'channel' => 'email',
                'customer_id' => $cafe, 'contact_email' => 'orders@greenleaf.test', 'order_id' => $orderOf($cafe)], [
                [3 * 24 - 2, null, 'note', 'Delivery note signed for 12. Invoice was keyed wrong.'],
                [3 * 24 - 2.5, null, 'reply', 'You are right, sorry. We sent a corrected invoice for 12 bottles; the balance is updated.'],
                [2 * 24 + 20, null, 'status', 'resolved'],
            ]],
            [30, null, ['subject' => 'Statement for November, please', 'category_id' => $cat['Billing and invoices'], 'priority' => 'normal', 'channel' => 'email',
                'customer_id' => $office, 'contact_email' => 'accounts@dhakaoffice.test', 'description' => 'Their auditor needs it this week.'], []],
            [26, 'sumaiya', ['subject' => 'Rice bag torn when it arrived', 'category_id' => $cat['Delivery'], 'priority' => 'high', 'channel' => 'phone',
                'customer_id' => $nusrat, 'order_id' => $orderOf($nusrat), 'description' => 'About a kilo spilled in the box. She sent a photo on WhatsApp.'], [
                [25.3, 'sumaiya', 'reply', 'Apologised and booked a new 5kg bag with tomorrow\'s delivery, no charge.'],
                [25.2, 'sumaiya', 'note', 'Tell the courier to stop stacking rice under the oil cartons.'],
                [20, 'sumaiya', 'status', 'resolved'],
            ]],
            [6, 'sumaiya', ['subject' => 'Refund for expired biscuits', 'category_id' => $cat['Returns and refunds'], 'priority' => 'urgent', 'channel' => 'walk_in',
                'customer_id' => $farhana, 'order_id' => $orderOf($farhana), 'description' => 'Three packs of Bisk Club, best before last week. Bought yesterday.'], [
                [5.5, 'sumaiya', 'note', 'Checked the shelf: four more expired packs, removed them. Need the owner to approve a cash refund.'],
            ]],
            [5, null, ['subject' => 'Delivery before 8am on Friday?', 'category_id' => $cat['Delivery'], 'priority' => 'normal', 'channel' => 'phone', 'customer_id' => $hotel,
                'description' => 'Friday breakfast service starts at 8. Asking if the weekly order can come at 7.'], [
                [4.5, 'sumaiya', 'assign', 'Sumaiya'], [4.2, 'sumaiya', 'reply', 'Checking with the van driver and will call back today.'], [4.1, 'sumaiya', 'status', 'pending'],
            ]],
            [2, 'sumaiya', ['subject' => 'Is the Pran mango juice sugar free?', 'category_id' => $cat['Product question'], 'priority' => 'low', 'channel' => 'social',
                'contact_name' => 'Rumana (Facebook)'], []],
            [1, 'sumaiya', ['subject' => 'Points missing from last purchase', 'priority' => 'normal', 'channel' => 'chat', 'customer_id' => $arif, 'order_id' => $orderOf($arif)], [
                [0.8, 'sumaiya', 'assign', 'Sumaiya'], [0.7, 'sumaiya', 'reply', 'Looking into it. Can you send a photo of the receipt?'],
            ]],
        ];

        foreach ($tickets as [$opened, $by, $body, $steps]) {
            $at($opened);
            $ticket = $this->as($by ? $people[$by] : null, fn () => $this->try('POST', 'tickets', array_filter($body, fn ($v) => $v !== null)));
            $this->supportSteps($ticket['data']['id'] ?? null, $steps, $people, $uid, $at, false);
        }

        // Staff ask for help through My work.
        foreach ([
            [2 * 24, 'rubina', ['subject' => 'November payslip is missing overtime', 'category_id' => $cat['Payslips and HR'], 'description' => '6 hours of overtime on the 22nd and 23rd for the stock count.'], [
                [2 * 24 - 3.2, null, 'reply', 'Added to the December run: 6 hours at 1.5x. Thanks for flagging it.'], [2 * 24 - 3.3, null, 'status', 'resolved'],
            ]],
            [20, 'karim', ['subject' => 'Receipt printer at counter 2 keeps jamming', 'category_id' => $cat['IT and equipment'], 'priority' => 'high', 'description' => 'Paper gets stuck every 10 or so receipts. Using counter 1 for now.'], [
                [19, null, 'assign', $owner], [18.5, null, 'reply', 'Try the other paper roll from the store room. The thin rolls jam that model.'],
                [3, 'karim', 'requester', 'New roll is better but it still jammed twice this morning.'],
            ]],
            [3, 'karim', ['subject' => 'Need a second uniform shirt', 'category_id' => $cat['Office and supplies'], 'priority' => 'low'], []],
        ] as [$opened, $by, $body, $steps]) {
            $at($opened);
            $ticket = $this->as($people[$by], fn () => $this->try('POST', 'me/requests', $body));
            $this->supportSteps($ticket['data']['id'] ?? null, $steps, $people, $uid, $at, true);
        }

        Carbon::setTestNow($resume);
        foreach ($people as $headers) {
            if ($headers) {
                \Laravel\Sanctum\PersonalAccessToken::findToken(substr($headers['Authorization'], 7))?->delete();
            }
        }

        // Leave the newest two support notifications unread for the owner; the rest were "seen" as they came in.
        $ownerUser = $owner ? User::find($owner) : null;
        if ($ownerUser) {
            $support = $ownerUser->unreadNotifications()->get()->filter(fn ($n) => str_starts_with((string) ($n->data['link'] ?? ''), '/app/support'))->sortByDesc('created_at');
            $support->slice(2)->each->markAsRead();
        }
    }

    /** Replies, notes, assignments and status changes on a ticket, each at its own time. */
    private function supportSteps(?int $id, array $steps, array $people, callable $uid, callable $at, bool $internal): void
    {
        if (!$id) {
            return;
        }
        foreach ($steps as [$hoursAgo, $who, $action, $value]) {
            $at($hoursAgo);
            $this->as($who ? $people[$who] : null, fn () => match ($action) {
                'reply'     => $this->try('POST', "tickets/{$id}/messages", ['body' => $value]),
                'note'      => $this->try('POST', "tickets/{$id}/messages", ['body' => $value, 'note' => true]),
                'status'    => $this->try('PUT', "tickets/{$id}", ['status' => $value]),
                'assign'    => $this->try('PUT', "tickets/{$id}", ['assignee_id' => is_string($value) ? $uid($value) : $value]),
                'requester' => $this->try('POST', "me/requests/{$id}/replies", ['body' => $value]),
            });
        }
    }

    private function tick(): int
    {
        if (!config('bos.demo.enabled')) {
            return self::FAILURE;
        }
        $owner = User::where('email', config('bos.demo.email'))->first();
        $business = $owner ? \App\Models\Business::where('owner_id', $owner->id)->first() : null;
        if (!$business) {
            $this->warn('No demo business yet.');
            return self::SUCCESS;
        }

        $token = $owner->createToken('demo-tick');
        $this->headers = [
            'Authorization' => 'Bearer ' . $token->plainTextToken,
            'X-Tenant-ID'   => (string) $business->tenant_id,
            'X-Business-ID' => (string) $business->id,
        ];

        try {
            $products = collect($this->api('GET', 'products?per_page=100')['data'])
                ->filter(fn ($p) => ($p['type'] ?? 'product') !== 'service')
                ->map(fn ($p) => ['id' => $p['id'], 'price' => (float) $p['sell_price'], 'stock' => (float) ($p['stock_quantity'] ?? 0), 'reorder' => 0])
                ->values()->all();
            $methods = ['cash', 'cash', 'card', 'mobile'];
            for ($i = mt_rand(1, 3); $i > 0; $i--) {
                $items = $this->basket($products);
                if ($items && $this->try('POST', 'pos/checkout', [
                    'items' => $items,
                    'payments' => [['amount' => $this->total($items, $products), 'method' => $methods[array_rand($methods)]]],
                ])) {
                    $this->consume($items, $products);
                }
            }
        } finally {
            $token->accessToken->delete();
        }

        return self::SUCCESS;
    }

    private function expense(int $account, int $paidFrom, float $amount, string $payee, string $what): void
    {
        $e = $this->try('POST', 'expenses', [
            'date' => Carbon::now('Asia/Dhaka')->toDateString(), 'account_id' => $account,
            'payment_account_id' => $paidFrom, 'amount' => $amount, 'payee' => $payee, 'description' => $what,
        ]);
        if ($e) {
            $this->try('POST', "expenses/{$e['data']['id']}/approve");
        }
    }

    /** A random basket of products that are in stock. */
    private function basket(array $products, int $min = 1, int $max = 4): array
    {
        $items = [];
        foreach ((array) array_rand($products, mt_rand($min, min($max, count($products)))) as $k) {
            $qty = mt_rand(1, 3);
            if ($products[$k]['stock'] - $qty < 2) {
                continue;
            }
            $items[] = ['product_id' => $products[$k]['id'], 'quantity' => $qty];
        }
        return $items;
    }

    private function total(array $items, array $products): float
    {
        // Same arithmetic as SalesService::writeItems (tax per line on the net).
        $byId = collect($products)->keyBy('id');
        $sum = 0;
        foreach ($items as $i) {
            $product = \App\Models\Product::withoutGlobalScopes()->find($i['product_id']);
            $net  = round($i['quantity'] * $byId[$i['product_id']]['price'], 2);
            $sum += $net + round($net * (float) $product->tax_rate / 100, 2);
        }
        return round($sum, 2);
    }

    private function consume(array $items, array &$products): void
    {
        foreach ($items as $i) {
            foreach ($products as $k => $p) {
                if ($p['id'] === $i['product_id']) {
                    $products[$k]['stock'] -= $i['quantity'];
                }
            }
        }
    }

    /** Like api() but returns null on a rejected request instead of stopping. */
    private function try(string $method, string $uri, array $data = []): ?array
    {
        try {
            return $this->api($method, $uri, $data);
        } catch (RuntimeException $e) {
            $this->line('<comment>skipped:</comment> ' . $e->getMessage());
            return null;
        }
    }

    /** One in-process API request, authenticated as the demo owner. */
    private function api(string $method, string $uri, array $data = []): array
    {
        app('auth')->forgetGuards();
        app()->forgetInstance('current_business');
        app()->forgetInstance('current_tenant');
        // The seed's own calls skip the per-user API limit: on a moved clock its counters would outlive the reset.
        app()->instance('bos.seeding', true);

        $server = ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json', 'REMOTE_ADDR' => '127.0.0.1'];
        foreach ($this->headers as $k => $v) {
            $server['HTTP_' . strtoupper(str_replace('-', '_', $k))] = $v;
        }

        $request  = Request::create('/api/v1/' . ltrim($uri, '/'), $method, [], [], [], $server, $data ? json_encode($data) : null);
        $response = app(HttpKernel::class)->handle($request);
        $status   = $response->getStatusCode();

        if ($status >= 300) {
            throw new RuntimeException("{$method} {$uri} -> {$status}: " . mb_substr((string) $response->getContent(), 0, 300));
        }

        return json_decode((string) $response->getContent(), true) ?? [];
    }
}
