<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\Stock;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Bills of materials and production runs; price lists per customer group and deliveries. */
class ManufacturingWholesaleTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;
    private ?int $warehouse = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        $this->h = $this->ownerWithBusiness();
        $apps = collect($this->getJson('/api/v1/apps', $this->h)->json('data.apps'))->where('enabled', true)->pluck('key');
        $this->putJson('/api/v1/apps', ['apps' => $apps->merge(['manufacturing', 'price_lists', 'delivery'])->unique()->values()->all()], $this->h)->assertOk();
    }

    private function staff(string $email, string $role, string $name): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $userId = $this->postJson('/api/v1/users', ['name' => $name, 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId], $this->h)->assertCreated()->json('data.id');
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');
        return [['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID'])), (int) $userId];
    }

    private function product(array $data): int
    {
        $id = $this->postJson('/api/v1/products', $data, $this->h)->assertCreated()->json('data.id');
        // The default warehouse appears with the first opening stock.
        $this->warehouse ??= $this->getJson('/api/v1/warehouses?all=1', $this->h)->json('data.0.id');
        return $id;
    }

    private function stock(int $product): float
    {
        return (float) Stock::withoutGlobalScopes()->where('product_id', $product)->where('warehouse_id', $this->warehouse)->value('quantity');
    }

    private function balanced(): void
    {
        $tb = $this->getJson('/api/v1/reports/trial-balance', $this->h)->assertOk();
        $this->assertEquals($tb->json('data.total_debit'), $tb->json('data.total_credit'));
    }

    public function test_bill_of_materials_and_production_run(): void
    {
        $h = $this->h;
        [$planner, $plannerId] = $this->staff('maker@example.com', 'production_manager', 'Selim Maker');
        [$seller] = $this->staff('seller@example.com', 'sales_staff', 'Nila Seller');

        $flour = $this->product(['name' => 'Flour (kg)', 'sku' => 'FLR', 'sell_price' => 70, 'cost_price' => 50, 'opening_stock' => 100]);
        $sugar = $this->product(['name' => 'Sugar (kg)', 'sku' => 'SUG', 'sell_price' => 100, 'cost_price' => 80, 'opening_stock' => 20]);
        $box = $this->product(['name' => 'Box', 'sku' => 'BOX', 'sell_price' => 8, 'cost_price' => 5, 'opening_stock' => 50]);
        $biscuit = $this->product(['name' => 'Biscuit pack', 'sku' => 'BIS', 'sell_price' => 60, 'cost_price' => 0]);
        $service = $this->product(['name' => 'Packing labour', 'sku' => 'LAB', 'type' => 'service', 'sell_price' => 10, 'track_stock' => false]);

        // One batch makes 40 packs. A product cannot be its own material; services are not materials.
        $this->postJson('/api/v1/boms', ['product_id' => $biscuit, 'name' => 'Biscuit, 40 packs', 'lines' => [['product_id' => $biscuit, 'quantity' => 1]]], $h)->assertStatus(422);
        $this->postJson('/api/v1/boms', ['product_id' => $biscuit, 'name' => 'Biscuit, 40 packs', 'lines' => [['product_id' => $service, 'quantity' => 1]]], $h)->assertStatus(422);
        $bom = $this->postJson('/api/v1/boms', [
            'product_id' => $biscuit, 'name' => 'Biscuit, 40 packs', 'output_quantity' => 40, 'extra_cost' => 200,
            'lines' => [['product_id' => $flour, 'quantity' => 10], ['product_id' => $sugar, 'quantity' => 2], ['product_id' => $box, 'quantity' => 40]],
        ], $h)->assertCreated();
        $this->assertEquals(860, $bom->json('data.cost.materials'));
        $this->assertEquals(1060, $bom->json('data.cost.batch'));
        $this->assertEquals(26.5, $bom->json('data.cost.per_unit'));
        $this->assertEquals(55.8, $bom->json('data.cost.margin'));
        $bomId = $bom->json('data.id');
        $this->getJson('/api/v1/boms', $seller)->assertForbidden();

        // Planning 80 packs doubles the materials; there are only 50 boxes.
        $big = $this->postJson('/api/v1/production', ['bom_id' => $bomId, 'warehouse_id' => $this->warehouse, 'quantity' => 80], $planner)
            ->assertCreated()->assertJsonPath('data.number', 'MO-00001');
        $this->assertEquals([20, 4, 80], array_map('floatval', array_column($big->json('data.lines'), 'quantity')));
        $this->assertEquals(400, $big->json('data.extra_cost'));
        $bigId = $big->json('data.id');
        $this->assertSame('Box', $this->getJson("/api/v1/production/{$bigId}", $planner)->json('data.shortages.0.name'));
        $this->postJson("/api/v1/production/{$bigId}/start", [], $planner)->assertStatus(422)
            ->assertJsonPath('errors.lines.0', 'Not enough material in stock: Box (short 30).');
        $this->postJson("/api/v1/production/{$bigId}/cancel", [], $planner)->assertOk();

        // 40 packs: start, then finish with a little waste: 38 made, 10.5 kg flour used.
        $run = $this->postJson('/api/v1/production', ['bom_id' => $bomId, 'warehouse_id' => $this->warehouse, 'quantity' => 40, 'assigned_to' => $plannerId], $h)
            ->assertCreated()->json('data');
        $titles = collect($this->getJson('/api/v1/notifications', $planner)->json('data'))->pluck('title')->all();
        $this->assertContains("Production run {$run['number']}", $titles);
        $this->postJson("/api/v1/production/{$run['id']}/start", [], $planner)->assertOk()->assertJsonPath('data.status', 'in_progress');
        $flourLine = collect($run['lines'])->firstWhere('product_id', $flour)['id'];
        $done = $this->postJson("/api/v1/production/{$run['id']}/complete", [
            'produced_quantity' => 38, 'lines' => [['id' => $flourLine, 'used_quantity' => 10.5]],
        ], $planner)->assertOk()->assertJsonPath('message', '38 × Biscuit pack added to stock.');
        $this->assertEquals(885, $done->json('data.material_cost'));          // 10.5×50 + 2×80 + 40×5
        $this->assertEquals(round(1085 / 38, 4), (float) $done->json('data.unit_cost'));
        $this->postJson("/api/v1/production/{$run['id']}/complete", [], $planner)->assertStatus(422);
        $this->postJson("/api/v1/production/{$run['id']}/cancel", [], $planner)->assertStatus(422);
        $this->putJson("/api/v1/production/{$run['id']}", ['extra_cost' => 1], $planner)->assertStatus(422);
        // A cancel that read the run before it was finished must not overwrite it.
        $stale = \App\Models\ProductionOrder::withoutGlobalScopes()->find($run['id'])->forceFill(['status' => 'in_progress'])->syncOriginal();
        try {
            app(\App\Services\ManufacturingService::class)->cancel($stale);
            $this->fail('A finished run was cancelled.');
        } catch (\Illuminate\Validation\ValidationException) {
            $this->assertSame('completed', \App\Models\ProductionOrder::withoutGlobalScopes()->find($run['id'])->status);
        }

        $this->assertEquals(38, $this->stock($biscuit));
        $this->assertEquals(89.5, $this->stock($flour));
        $this->assertEquals(18, $this->stock($sugar));
        $this->assertEquals(10, $this->stock($box));
        $this->assertEquals(28.55, (float) $this->getJson("/api/v1/products/{$biscuit}", $h)->json('data.cost_price'));
        $types = collect($this->getJson('/api/v1/inventory/movements', $h)->json('data'))->pluck('type')->unique()->values()->all();
        $this->assertContains('production_in', $types);
        $this->assertContains('production_out', $types);

        // Materials move inside inventory; labour and other costs are added to it.
        $bs = $this->getJson('/api/v1/reports/balance-sheet', $h)->assertOk();
        $inventory = collect($bs->json('data.assets'))->firstWhere('system_key', 'inventory');
        $this->assertEquals(6850 + 200, $inventory['balance']);
        $this->balanced();

        $list = $this->getJson('/api/v1/production', $h)->assertOk();
        $this->assertSame(1, $list->json('summary.done_month'));

        // Only 10 boxes are left for a run of 40: it cannot finish as planned, but can with what was really made and used.
        $short = $this->postJson('/api/v1/production', ['bom_id' => $bomId, 'warehouse_id' => $this->warehouse, 'quantity' => 40], $planner)->assertCreated()->json('data');
        $this->postJson("/api/v1/production/{$short['id']}/complete", [], $planner)->assertStatus(422);
        $this->assertEquals(89.5, $this->stock($flour));
        $boxLine = collect($short['lines'])->firstWhere('product_id', $box)['id'];
        $this->postJson("/api/v1/production/{$short['id']}/complete", ['produced_quantity' => 10, 'lines' => [['id' => $boxLine, 'used_quantity' => 10]]], $planner)->assertOk();
        $this->assertEquals(48, $this->stock($biscuit));
        $this->assertEquals(0, $this->stock($box));
        $this->balanced();
    }

    public function test_price_lists_and_deliveries(): void
    {
        $h = $this->h;
        [$keeper] = $this->staff('store@example.com', 'store_keeper', 'Rana Store');
        [$driver, $driverId] = $this->staff('driver@example.com', 'delivery_driver', 'Jalal Driver');
        [$driver2] = $this->staff('driver2@example.com', 'delivery_driver', 'Monir Driver');

        $soap = $this->product(['name' => 'Soap carton', 'sku' => 'SOAP', 'sell_price' => 60, 'cost_price' => 40, 'opening_stock' => 200]);
        $oil = $this->product(['name' => 'Oil tin', 'sku' => 'OIL', 'sell_price' => 100, 'cost_price' => 70, 'opening_stock' => 50]);

        $dealer = $this->postJson('/api/v1/customers', ['name' => 'Karim Store', 'phone' => '01711000000', 'address' => '12 Station Road, Mirpur', 'customer_group' => 'Dealer'], $h)
            ->assertCreated()->json('data.id');
        $walkIn = $this->postJson('/api/v1/customers', ['name' => 'Rumi Akter'], $h)->assertCreated()->json('data.id');

        // Dealers pay 50 a carton, 45 from 20 cartons, and 10% off everything else.
        $this->postJson('/api/v1/price-lists', ['name' => 'Dealer prices', 'customer_group' => 'dealer', 'discount_percent' => 10, 'items' => [
            ['product_id' => $soap, 'price' => 50], ['product_id' => $soap, 'min_quantity' => 1, 'price' => 49],
        ]], $h)->assertStatus(422); // the same quantity break twice
        $list = $this->postJson('/api/v1/price-lists', ['name' => 'Dealer prices', 'customer_group' => 'dealer', 'discount_percent' => 10, 'items' => [
            ['product_id' => $soap, 'price' => 50], ['product_id' => $soap, 'min_quantity' => 20, 'price' => 45],
        ]], $h)->assertCreated();
        $this->assertSame(1, $list->json('data.customers_count'));
        $this->assertSame('Dealer prices', $this->getJson("/api/v1/customers/{$dealer}/prices", $h)->json('data.name'));
        $this->assertNull($this->getJson("/api/v1/customers/{$walkIn}/prices", $h)->json('data'));

        // An order for the dealer picks up the list; a typed price wins.
        $order = $this->postJson('/api/v1/orders', ['customer_id' => $dealer, 'complete' => true, 'items' => [
            ['product_id' => $soap, 'quantity' => 20],
            ['product_id' => $oil, 'quantity' => 1],
            ['product_id' => $oil, 'quantity' => 1, 'unit_price' => 95],
        ]], $h)->assertCreated();
        $this->assertEquals(['45.00', '90.00', '95.00'], array_column($order->json('data.items'), 'unit_price'));
        $this->assertEquals(1085, $order->json('data.total'));
        $small = $this->postJson('/api/v1/orders', ['customer_id' => $dealer, 'items' => [['product_id' => $soap, 'quantity' => 5]]], $h)->assertCreated();
        $this->assertSame('50.00', $small->json('data.items.0.unit_price'));
        $retail = $this->postJson('/api/v1/orders', ['customer_id' => $walkIn, 'items' => [['product_id' => $soap, 'quantity' => 20]]], $h)->assertCreated();
        $this->assertSame('60.00', $retail->json('data.items.0.unit_price'));
        $quote = $this->postJson('/api/v1/quotations', ['customer_id' => $dealer, 'items' => [['product_id' => $oil, 'quantity' => 3]]], $h)->assertCreated();
        $this->assertSame('90.00', $quote->json('data.items.0.unit_price'));

        // A coupon is measured against the list price: 10% of 90, not of 100, and its minimum spend too.
        $this->postJson('/api/v1/coupons', ['code' => 'TEN', 'type' => 'percent', 'value' => 10], $h)->assertCreated();
        $this->postJson('/api/v1/coupons', ['code' => 'MIN95', 'type' => 'percent', 'value' => 10, 'min_order' => 95], $h)->assertCreated();
        $line = ['customer_id' => $dealer, 'items' => [['product_id' => $oil, 'quantity' => 1]]];
        $this->assertEquals(81, $this->postJson('/api/v1/orders', $line + ['coupon_code' => 'TEN'], $h)->assertCreated()->json('data.total'));
        $this->postJson('/api/v1/orders', $line + ['coupon_code' => 'MIN95'], $h)->assertStatus(422);

        // The store keeper sends it out; cash is collected at the door.
        $orderId = $order->json('data.id');
        $delivery = $this->postJson('/api/v1/deliveries', ['order_id' => $orderId, 'area' => 'Mirpur'], $keeper)->assertCreated()
            ->assertJsonPath('data.number', 'DL-00001')->assertJsonPath('data.address', '12 Station Road, Mirpur')
            ->assertJsonPath('data.contact_name', 'Karim Store');
        $this->assertEquals(1085, $delivery->json('data.cod_amount'));
        $d1 = $delivery->json('data.id');
        $this->postJson('/api/v1/deliveries', ['order_id' => $orderId], $keeper)->assertStatus(422);

        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'packed'], $keeper)->assertOk();
        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'dispatched'], $keeper)->assertStatus(422); // no driver yet
        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'dispatched', 'driver_id' => $driverId, 'vehicle' => 'Van 2'], $keeper)
            ->assertOk()->assertJsonPath('message', 'Out for delivery.');
        $titles = collect($this->getJson('/api/v1/notifications', $driver)->json('data'))->pluck('title')->all();
        $this->assertContains('Delivery DL-00001', $titles);

        // Drivers see only their own runs and can only close them.
        $this->assertSame(1, $this->getJson('/api/v1/deliveries', $driver)->assertOk()->json('meta.total'));
        $this->assertSame(0, $this->getJson('/api/v1/deliveries', $driver2)->assertOk()->json('meta.total'));
        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'delivered'], $driver2)->assertNotFound();
        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'cancelled'], $driver)->assertForbidden();
        $this->postJson('/api/v1/deliveries', ['address' => 'Somewhere'], $driver)->assertForbidden();
        $this->putJson("/api/v1/deliveries/{$d1}", ['cod_amount' => 0], $driver)->assertForbidden();
        $this->assertEquals(1085, $this->getJson('/api/v1/deliveries', $keeper)->json('summary.cash_to_collect'));
        $this->postJson("/api/v1/deliveries/{$d1}/status", ['status' => 'delivered', 'collected_amount' => 1085, 'received_by' => 'Karim'], $driver)
            ->assertOk()->assertJsonPath('data.status', 'delivered');
        $this->assertSame('paid', $this->getJson("/api/v1/orders/{$orderId}", $h)->json('data.payment_status'));
        $this->assertEquals(1085, $this->getJson('/api/v1/deliveries', $keeper)->json('summary.cash_today'));
        $this->putJson("/api/v1/deliveries/{$d1}", ['address' => 'Elsewhere'], $keeper)->assertStatus(422);

        // A failed delivery cannot be retried once the order has a new one.
        $again = $small->json('data.id');
        $first = $this->postJson('/api/v1/deliveries', ['order_id' => $again, 'driver_id' => $driverId], $h)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/deliveries/{$first}/status", ['status' => 'dispatched'], $h)->assertOk();
        $this->postJson("/api/v1/deliveries/{$first}/status", ['status' => 'failed', 'failure_reason' => 'Nobody home'], $h)->assertOk();
        $second = $this->postJson('/api/v1/deliveries', ['order_id' => $again], $h)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/deliveries/{$first}/status", ['status' => 'pending'], $h)->assertStatus(422);
        $this->postJson("/api/v1/deliveries/{$second}/status", ['status' => 'cancelled'], $h)->assertOk();
        $this->postJson("/api/v1/deliveries/{$first}/status", ['status' => 'pending'], $h)->assertOk();
        $this->postJson("/api/v1/deliveries/{$first}/status", ['status' => 'cancelled'], $h)->assertOk();

        // After a partial return the driver collects only what is still owed, also on a delivery already on its way.
        $owed = $this->postJson('/api/v1/orders', ['customer_id' => $dealer, 'complete' => true, 'items' => [['product_id' => $soap, 'quantity' => 5]]], $h)->assertCreated()->json('data');
        // The store keeper can look up what to deliver and to whom, without access to sales.
        $this->getJson('/api/v1/orders', $keeper)->assertForbidden();
        $this->getJson('/api/v1/deliveries/orders?search=karim', $keeper)->assertOk()
            ->assertJsonPath('data.0.id', $owed['id'])->assertJsonPath('data.0.customer.address', '12 Station Road, Mirpur');
        $this->assertNotContains($orderId, array_column($this->getJson('/api/v1/deliveries/orders', $keeper)->json('data'), 'id'));
        $found = $this->getJson('/api/v1/deliveries/customers?search=karim', $keeper)->assertOk()->json('data');
        $this->assertSame([['id' => $dealer, 'name' => 'Karim Store', 'phone' => '01711000000', 'address' => '12 Station Road, Mirpur']], $found);
        $this->getJson('/api/v1/deliveries/orders', $driver)->assertForbidden();
        $this->getJson('/api/v1/deliveries/customers', $driver)->assertForbidden();
        $run = $this->postJson('/api/v1/deliveries', ['order_id' => $owed['id'], 'driver_id' => $driverId], $h)->assertCreated()->json('data');
        $this->assertEquals($owed['total'], $run['cod_amount']);
        $this->postJson("/api/v1/deliveries/{$run['id']}/status", ['status' => 'dispatched'], $h)->assertOk();
        $this->postJson("/api/v1/orders/{$owed['id']}/return", ['lines' => [['item_id' => $owed['items'][0]['id'], 'quantity' => 1]]], $h)->assertOk();
        $left = round($owed['total'] * 0.8, 2);
        $this->assertEquals($left, $this->getJson("/api/v1/deliveries/{$run['id']}", $h)->assertOk()->json('data.order.balance_due'));
        $this->assertEquals($left, $this->getJson('/api/v1/deliveries', $h)->json('summary.cash_to_collect'));
        $this->putJson("/api/v1/deliveries/{$run['id']}", ['cod_amount' => $owed['total']], $h)->assertStatus(422)->assertJsonValidationErrors('cod_amount');
        $this->postJson("/api/v1/deliveries/{$run['id']}/status", ['status' => 'failed', 'failure_reason' => 'Nobody home'], $h)->assertOk();
        $this->postJson('/api/v1/deliveries', ['order_id' => $owed['id'], 'cod_amount' => $owed['total']], $h)->assertStatus(422)->assertJsonValidationErrors('cod_amount');
        $next = $this->postJson('/api/v1/deliveries', ['order_id' => $owed['id']], $h)->assertCreated()->json('data');
        $this->assertEquals($left, $next['cod_amount']);
        $this->postJson("/api/v1/deliveries/{$next['id']}/status", ['status' => 'cancelled'], $h)->assertOk();

        // Cash needs an order to go against. Sales staff can book a delivery that someone else drives.
        $this->postJson('/api/v1/deliveries', ['customer_id' => $dealer, 'cod_amount' => 100], $h)->assertStatus(422)->assertJsonValidationErrors('cod_amount');
        [$seller] = $this->staff('seller2@example.com', 'sales_staff', 'Nila Seller');
        $booked = $this->postJson('/api/v1/deliveries', ['customer_id' => $dealer], $seller)->assertCreated()->json('data.id');
        $this->putJson("/api/v1/deliveries/{$booked}", ['cod_amount' => 100], $h)->assertStatus(422);
        $this->deleteJson("/api/v1/deliveries/{$booked}", [], $h)->assertOk();

        // A run without an order: the customer was out. It goes back in the queue for tomorrow.
        $d2 = $this->postJson('/api/v1/deliveries', ['customer_id' => $walkIn, 'address' => 'House 5, Road 3, Uttara', 'driver_id' => $driverId], $h)
            ->assertCreated()->json('data.id');
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'dispatched'], $h)->assertOk();
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'failed'], $driver)->assertStatus(422);
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'failed', 'failure_reason' => 'Nobody home'], $driver)->assertOk();
        $titles = collect($this->getJson('/api/v1/notifications', $keeper)->json('data'))->pluck('title')->all();
        $this->assertContains('Delivery DL-00002 failed', $titles);
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'pending', 'scheduled_for' => now()->addDay()->toDateString()], $keeper)->assertOk();
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'dispatched'], $keeper)->assertOk();
        $this->postJson("/api/v1/deliveries/{$d2}/status", ['status' => 'delivered', 'collected_amount' => 50], $driver)->assertStatus(422); // no order to pay
        $this->deleteJson("/api/v1/deliveries/{$d2}", [], $h)->assertStatus(422);

        $this->balanced();
    }
}
