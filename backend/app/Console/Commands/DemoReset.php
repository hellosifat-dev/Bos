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
            $this->seedShop($tz);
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
        $customers = [];
        foreach ([
            ['Nusrat Jahan', '+880 1711-100201'], ['Tanvir Hasan', '+880 1811-100202'],
            ['Farhana Akter', '+880 1911-100203'], ['Mahmudul Karim', '+880 1611-100204'],
            ['Shirin Sultana', '+880 1511-100205'], ['Arif Chowdhury', '+880 1711-100206'],
            ['Green Leaf Café', '+880 1811-100207'], ['Dhaka Office Supplies', '+880 1911-100208'],
        ] as [$name, $phone]) {
            $customers[] = $this->api('POST', 'customers', ['name' => $name, 'phone' => $phone])['data']['id'];
        }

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
                $order = $this->try('POST', 'pos/checkout', [
                    'items' => $items,
                    'payments' => [['amount' => $this->total($items, $products), 'method' => $methods[array_rand($methods)]]],
                ]);
                if ($order) {
                    $this->consume($items, $products);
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

    /** A couple of walk-in sales at the current time, so "today" fills up during the day. */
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
