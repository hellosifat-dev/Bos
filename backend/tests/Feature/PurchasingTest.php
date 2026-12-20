<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\Role;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Suppliers, purchase orders, receiving, returns, bills and supplier payments. */
class PurchasingTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        $this->h = $this->ownerWithBusiness();
    }

    private function staff(string $email, string $role): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $this->postJson('/api/v1/users', ['name' => 'Staff', 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId], $this->h)->assertCreated();
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');

        return ['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID']));
    }

    private function balance(string $key): float
    {
        $tb = collect($this->getJson('/api/v1/reports/trial-balance', $this->h)->assertOk()->json('data.accounts'));
        $row = $tb->firstWhere('system_key', $key);
        return round((float) ($row['debit'] ?? 0) - (float) ($row['credit'] ?? 0), 2);
    }

    private function assertBooksBalance(): void
    {
        $tb = $this->getJson('/api/v1/reports/trial-balance', $this->h)->assertOk();
        $this->assertEquals($tb->json('data.total_debit'), $tb->json('data.total_credit'));
    }

    public function test_order_receive_return_bill_and_pay(): void
    {
        $product = $this->postJson('/api/v1/products', [
            'name' => 'Rice 5 kg', 'sku' => 'RICE-5', 'cost_price' => 300, 'sell_price' => 395, 'opening_stock' => 10,
        ], $this->h)->assertCreated()->json('data.id');

        $supplier = $this->postJson('/api/v1/suppliers', [
            'name' => 'Fresh Foods Ltd', 'phone' => '+880 1700-111222', 'payment_terms_days' => 15,
        ], $this->h)->assertCreated()->json('data.id');

        // A buyer raises the order; it waits for someone else's approval.
        $buyer = $this->staff('buyer@example.com', 'purchase_manager');
        $po = $this->postJson('/api/v1/purchase-orders', [
            'supplier_id' => $supplier, 'items' => [['product_id' => $product, 'quantity' => 10, 'unit_cost' => 360]],
        ], $buyer)->assertCreated();
        $poId = $po->json('data.id');
        $this->assertSame('PO-000001', $po->json('data.number'));
        $this->assertSame('pending', $po->json('data.status'));
        $this->assertEquals(3600, $po->json('data.total'));

        $this->postJson("/api/v1/purchase-orders/{$poId}/receive", [], $buyer)->assertStatus(422); // not approved yet
        $this->postJson("/api/v1/purchase-orders/{$poId}/approve", [], $buyer)->assertStatus(422); // maker-checker
        $this->assertSame('purchase', collect($this->getJson('/api/v1/approvals', $this->h)->json('data'))->first()['type']);
        $this->postJson("/api/v1/purchase-orders/{$poId}/approve", [], $this->h)->assertOk()->assertJsonPath('data.status', 'approved');

        // Half arrives: stock up, average cost moves, a bill is raised and posted.
        $item = $po->json('data.items.0.id');
        $bill = $this->postJson("/api/v1/purchase-orders/{$poId}/receive", ['lines' => [['item_id' => $item, 'quantity' => 5]], 'supplier_reference' => 'INV-778'], $buyer)
            ->assertCreated();
        $this->assertEquals(1800, $bill->json('data.total'));
        $this->assertSame('BILL-000001', $bill->json('data.number'));
        $this->assertSame(now()->addDays(15)->toDateString(), substr($bill->json('data.due_date'), 0, 10));
        $this->assertSame('partial', $this->getJson("/api/v1/purchase-orders/{$poId}", $this->h)->json('data.status'));
        $this->assertEquals(15, $this->getJson("/api/v1/products/{$product}", $this->h)->json('data.stock_quantity'));
        $this->assertEquals(320, (float) $this->getJson("/api/v1/products/{$product}", $this->h)->json('data.cost_price')); // (10×300 + 5×360) ÷ 15

        $this->postJson("/api/v1/purchase-orders/{$poId}/receive", ['lines' => [['item_id' => $item, 'quantity' => 6]]], $buyer)->assertStatus(422); // only 5 due
        $this->postJson("/api/v1/purchase-orders/{$poId}/receive", [], $buyer)->assertCreated(); // the rest
        $this->assertSame('received', $this->getJson("/api/v1/purchase-orders/{$poId}", $this->h)->json('data.status'));
        $this->assertEquals(3600, $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->json('data.balance_due'));
        $this->assertEquals(-3600, $this->balance('payable'));

        // Two damaged bags go back: stock and what we owe both drop.
        $this->postJson("/api/v1/purchase-orders/{$poId}/return", ['lines' => [['item_id' => $item, 'quantity' => 2]], 'reason' => 'Torn bags'], $buyer)->assertOk();
        $this->assertEquals(18, $this->getJson("/api/v1/products/{$product}", $this->h)->json('data.stock_quantity'));
        $this->assertEquals(2880, $this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->json('data.balance_due'));
        $this->postJson("/api/v1/purchase-orders/{$poId}/return", ['lines' => [['item_id' => $item, 'quantity' => 9]]], $buyer)->assertStatus(422);

        // Pay the first bill in part, then in full. Store keepers cannot pay.
        $billId = $bill->json('data.id');
        $this->postJson("/api/v1/supplier-bills/{$billId}/pay", ['amount' => 100, 'method' => 'cash'], $this->staff('store@example.com', 'store_keeper'))->assertForbidden();
        $accountant = $this->staff('acc@example.com', 'accountant');
        $this->postJson("/api/v1/supplier-bills/{$billId}/pay", ['amount' => 1000, 'method' => 'bank', 'reference' => 'TRX-1'], $accountant)->assertCreated();
        $this->assertSame('partial', $this->getJson("/api/v1/supplier-bills/{$billId}", $this->h)->json('data.status'));
        $left = $this->getJson("/api/v1/supplier-bills/{$billId}", $this->h)->json('data.balance_due');
        $this->postJson("/api/v1/supplier-bills/{$billId}/pay", ['amount' => $left + 1, 'method' => 'bank'], $accountant)->assertStatus(422);
        $this->postJson("/api/v1/supplier-bills/{$billId}/pay", ['amount' => $left, 'method' => 'bank'], $accountant)->assertCreated();
        $this->assertSame('paid', $this->getJson("/api/v1/supplier-bills/{$billId}", $this->h)->json('data.status'));

        $statement = $this->getJson("/api/v1/suppliers/{$supplier}/statement", $this->h)->assertOk();
        $this->assertEquals($this->getJson("/api/v1/suppliers/{$supplier}", $this->h)->json('data.balance_due'), $statement->json('data.balance'));
        $this->assertEquals(-$statement->json('data.balance'), $this->balance('payable'));

        $payables = $this->getJson('/api/v1/reports/payables', $this->h)->assertOk();
        $this->assertEquals($statement->json('data.balance'), $payables->json('data.totals.total'));
        $purchases = $this->getJson('/api/v1/reports/purchases', $this->h)->assertOk();
        $this->assertEquals(3600, $purchases->json('data.total_received'));
        $this->assertEquals(720, $purchases->json('data.total_returned'));

        $this->assertBooksBalance();
    }

    public function test_direct_bill_opening_balance_and_rules(): void
    {
        $supplier = $this->postJson('/api/v1/suppliers', ['name' => 'Gulshan Properties', 'opening_balance' => 5000], $this->h)->assertCreated();
        $sid = $supplier->json('data.id');
        $this->assertEquals(5000, $supplier->json('data.balance_due'));
        $this->putJson("/api/v1/suppliers/{$sid}", ['opening_balance' => 1], $this->h)->assertStatus(422);

        $rent = Account::where('code', '6100')->value('id');
        $this->postJson('/api/v1/supplier-bills', ['supplier_id' => $sid, 'account_id' => $rent, 'total' => 65000, 'description' => 'Shop rent'], $this->h)
            ->assertCreated()->assertJsonPath('data.status', 'unpaid');
        $this->assertEquals(70000, $this->getJson("/api/v1/suppliers/{$sid}", $this->h)->json('data.balance_due'));

        // Income accounts are not something you are billed for.
        $sales = Account::where('system_key', 'sales')->value('id');
        $this->postJson('/api/v1/supplier-bills', ['supplier_id' => $sid, 'account_id' => $sales, 'total' => 10], $this->h)->assertStatus(422);

        // Services cannot go on a purchase order; a supplier with bills cannot be deleted.
        $service = $this->postJson('/api/v1/products', ['name' => 'Delivery', 'sku' => 'SVC-1', 'type' => 'service', 'sell_price' => 50], $this->h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/purchase-orders', ['supplier_id' => $sid, 'items' => [['product_id' => $service, 'quantity' => 1]]], $this->h)->assertStatus(422);
        $this->deleteJson("/api/v1/suppliers/{$sid}", [], $this->h)->assertStatus(422);

        $this->assertEquals(-70000, $this->balance('payable'));
        $this->assertBooksBalance();
    }

    public function test_rejected_and_cancelled_orders_and_app_switch(): void
    {
        $product = $this->postJson('/api/v1/products', ['name' => 'Soap', 'sku' => 'SOAP', 'cost_price' => 40, 'sell_price' => 55], $this->h)->assertCreated()->json('data.id');
        $sid = $this->postJson('/api/v1/suppliers', ['name' => 'Keya'], $this->h)->assertCreated()->json('data.id');
        $make = fn () => $this->postJson('/api/v1/purchase-orders', ['supplier_id' => $sid, 'items' => [['product_id' => $product, 'quantity' => 24]]], $this->h)->assertCreated()->json('data.id');

        $a = $make();
        $this->assertEquals(960, $this->getJson("/api/v1/purchase-orders/{$a}", $this->h)->json('data.total')); // cost price by default
        $this->putJson("/api/v1/purchase-orders/{$a}", ['items' => [['product_id' => $product, 'quantity' => 12, 'unit_cost' => 38]]], $this->h)->assertOk()->assertJsonPath('data.total', '456.00');
        $this->postJson("/api/v1/purchase-orders/{$a}/reject", [], $this->h)->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->putJson("/api/v1/purchase-orders/{$a}", ['notes' => 'x'], $this->h)->assertStatus(422);

        $b = $make();
        $this->postJson("/api/v1/purchase-orders/{$b}/approve", [], $this->h)->assertOk();
        $this->postJson("/api/v1/purchase-orders/{$b}/cancel", [], $this->h)->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->postJson("/api/v1/purchase-orders/{$b}/receive", [], $this->h)->assertStatus(422);

        // Switching Purchasing off closes it.
        $apps = collect($this->getJson('/api/v1/apps', $this->h)->json('data.apps'))->where('enabled', true)->pluck('key')->reject(fn ($k) => $k === 'purchasing')->values()->all();
        $this->putJson('/api/v1/apps', ['apps' => $apps], $this->h)->assertOk();
        $this->getJson('/api/v1/purchase-orders', $this->h)->assertForbidden();
        $this->getJson('/api/v1/suppliers', $this->h)->assertForbidden();
    }
}
