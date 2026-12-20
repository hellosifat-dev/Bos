<?php

namespace Tests\Feature;

use App\Models\Role;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Leads, pipeline, quotations, credit sales, coupons, loyalty, segments, campaigns and commission. */
class CrmMarketingTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;
    private int $product;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        $this->h = $this->ownerWithBusiness();
        $this->product = $this->postJson('/api/v1/products', [
            'name' => 'Office chair', 'sku' => 'CHAIR', 'sell_price' => 100, 'cost_price' => 60, 'opening_stock' => 50,
        ], $this->h)->assertCreated()->json('data.id');
    }

    private function stock(): float
    {
        return (float) $this->getJson("/api/v1/products/{$this->product}", $this->h)->json('data.stock_quantity');
    }

    private function staff(string $email, string $role): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $user = $this->postJson('/api/v1/users', ['name' => 'Staff', 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId], $this->h)->assertCreated()->json('data.id');
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');

        return [$user, ['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID']))];
    }

    private function assertBooksBalance(): void
    {
        $tb = $this->getJson('/api/v1/reports/trial-balance', $this->h)->assertOk();
        $this->assertEquals($tb->json('data.total_debit'), $tb->json('data.total_credit'));
    }

    public function test_lead_becomes_customer_deal_quote_and_credit_invoice(): void
    {
        $h = $this->h;
        $lead = $this->postJson('/api/v1/leads', ['name' => 'Karim Hossain', 'company' => 'Delta Traders', 'phone' => '01711000000', 'source' => 'referral', 'estimated_value' => 5000], $h)
            ->assertCreated()->assertJsonPath('data.status', 'new')->json('data.id');

        $converted = $this->postJson("/api/v1/leads/{$lead}/convert", ['create_deal' => true, 'deal' => ['title' => 'Delta office chairs']], $h)->assertOk();
        $customer = $converted->json('data.customer.id');
        $deal = $converted->json('data.deal.id');
        $this->assertEquals('Delta Traders', $converted->json('data.customer.name'));
        $this->postJson("/api/v1/leads/{$lead}/convert", [], $h)->assertStatus(422);

        $board = $this->getJson('/api/v1/deals/board', $h)->assertOk();
        $this->assertCount(6, $board->json('data.stages'));
        $this->assertEquals($deal, $board->json('data.stages.0.deals.0.id'));
        $this->assertEquals(5000, $board->json('data.open_value'));

        $this->putJson("/api/v1/customers/{$customer}", ['credit_limit' => 1500, 'payment_terms_days' => 30, 'customer_group' => 'Corporate'], $h)->assertOk();

        $quote = $this->postJson('/api/v1/quotations', [
            'customer_id' => $customer, 'deal_id' => $deal, 'discount' => 100,
            'items' => [['product_id' => $this->product, 'quantity' => 20]],
        ], $h)->assertCreated()->assertJsonPath('data.number', 'QT-000001')->assertJsonPath('data.total', '1900.00')->json('data.id');

        $this->postJson("/api/v1/quotations/{$quote}/sent", [], $h)->assertOk()->assertJsonPath('data.status', 'sent');
        $this->assertEquals('Proposal sent', $this->getJson("/api/v1/deals/{$deal}", $h)->json('data.stage.name'));
        $this->postJson("/api/v1/quotations/{$quote}/accepted", [], $h)->assertOk();
        $this->assertEquals('won', $this->getJson("/api/v1/deals/{$deal}", $h)->json('data.status'));

        // Over the credit limit: nothing happens, stock untouched.
        $this->postJson("/api/v1/quotations/{$quote}/convert", ['complete' => true], $h)->assertStatus(422)->assertJsonValidationErrors('customer_id');
        $this->assertEquals(50, $this->stock());

        $this->putJson("/api/v1/customers/{$customer}", ['credit_limit' => 5000], $h)->assertOk();
        $order = $this->postJson("/api/v1/quotations/{$quote}/convert", ['complete' => true], $h)->assertOk()
            ->assertJsonPath('data.status', 'completed')->assertJsonPath('data.total', '1900.00')
            ->assertJsonPath('data.due_date', now()->addDays(30)->toDateString())->json('data.id');
        $this->assertEquals(30, $this->stock());
        $this->getJson("/api/v1/quotations/{$quote}", $h)->assertJsonPath('data.status', 'converted')->assertJsonPath('data.order.id', $order);
        $this->postJson("/api/v1/quotations/{$quote}/convert", [], $h)->assertStatus(422);

        $aging = $this->getJson('/api/v1/reports/receivables', $h)->assertOk();
        $this->assertEquals(1900, $aging->json('data.totals.current'));
        $this->assertEquals(0, $aging->json('data.totals.d1_30'));

        $this->postJson("/api/v1/orders/{$order}/payments", ['amount' => 900, 'method' => 'bank'], $h)->assertCreated();
        $statement = $this->getJson("/api/v1/customers/{$customer}/statement", $h)->assertOk();
        $this->assertEquals(1000, $statement->json('data.balance'));
        $this->assertEquals(4000, $statement->json('data.available_credit'));
        $this->assertCount(2, $statement->json('data.lines'));

        // Follow-ups.
        $activity = $this->postJson('/api/v1/activities', [
            'subject_type' => 'customer', 'subject_id' => $customer, 'type' => 'call', 'title' => 'Ask about the balance', 'due_at' => now()->subHour()->toDateTimeString(),
        ], $h)->assertCreated()->json('data.id');
        $this->assertEquals([$activity], collect($this->getJson('/api/v1/activities?view=overdue&mine=1', $h)->json('data'))->pluck('id')->all());
        $this->postJson("/api/v1/activities/{$activity}/complete", [], $h)->assertOk();
        $this->assertCount(0, $this->getJson('/api/v1/activities?view=overdue', $h)->json('data'));
        $this->postJson('/api/v1/activities', ['subject_type' => 'deal', 'title' => 'No subject id'], $h)->assertStatus(422);

        $crm = $this->getJson('/api/v1/reports/crm', $h)->assertOk();
        $this->assertEquals(1, $crm->json('data.won.count'));
        $this->assertEquals(1, $crm->json('data.leads.converted'));
        $this->assertBooksBalance();
    }

    public function test_coupons_and_loyalty_points_at_the_till(): void
    {
        $h = $this->h;
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Nusrat', 'phone' => '01800000000'], $h)->json('data.id');
        $this->putJson('/api/v1/loyalty/settings', ['enabled' => true, 'spend_per_point' => 100, 'point_value' => 1], $h)->assertOk();
        $this->postJson('/api/v1/coupons', ['code' => 'save10', 'type' => 'percent', 'value' => 10, 'min_order' => 500, 'max_uses' => 1], $h)
            ->assertCreated()->assertJsonPath('data.code', 'SAVE10');
        $this->postJson('/api/v1/coupons', ['code' => 'BIG', 'type' => 'percent', 'value' => 150], $h)->assertStatus(422);

        $this->postJson('/api/v1/coupons/check', ['code' => 'SAVE10', 'amount' => 300], $h)->assertStatus(422);
        $this->postJson('/api/v1/coupons/check', ['code' => 'save10', 'amount' => 1000], $h)->assertOk()->assertJsonPath('data.discount', 100);

        $first = $this->postJson('/api/v1/pos/checkout', [
            'customer_id' => $customer, 'coupon_code' => 'SAVE10',
            'items' => [['product_id' => $this->product, 'quantity' => 10]],
            'payments' => [['amount' => 900, 'method' => 'cash']],
        ], $h)->assertCreated()->assertJsonPath('data.total', '900.00')->assertJsonPath('data.coupon_discount', '100.00')->json('data.id');
        $this->assertEquals(9, $this->getJson("/api/v1/loyalty/customers/{$customer}", $h)->json('data.points'));

        $this->postJson('/api/v1/pos/checkout', [
            'coupon_code' => 'SAVE10', 'items' => [['product_id' => $this->product, 'quantity' => 10]], 'payments' => [['amount' => 900, 'method' => 'cash']],
        ], $h)->assertStatus(422)->assertJsonValidationErrors('coupon_code');

        $this->postJson('/api/v1/pos/checkout', [
            'customer_id' => $customer, 'loyalty_points' => 50, 'items' => [['product_id' => $this->product, 'quantity' => 1]],
        ], $h)->assertStatus(422)->assertJsonValidationErrors('loyalty_points');
        $this->postJson('/api/v1/pos/checkout', [
            'customer_id' => $customer, 'loyalty_points' => 5, 'items' => [['product_id' => $this->product, 'quantity' => 1]],
            'payments' => [['amount' => 95, 'method' => 'cash']],
        ], $h)->assertCreated()->assertJsonPath('data.total', '95.00')->assertJsonPath('data.loyalty_discount', '5.00');
        $this->assertEquals(4, $this->getJson("/api/v1/loyalty/customers/{$customer}", $h)->json('data.points'));

        // Returning the first sale takes back the points it earned, as far as the customer still has them.
        $this->postJson("/api/v1/orders/{$first}/return", ['lines' => []], $h)->assertOk();
        $this->assertEquals(0, $this->getJson("/api/v1/loyalty/customers/{$customer}", $h)->json('data.points'));
        $this->postJson('/api/v1/loyalty/adjust', ['customer_id' => $customer, 'points' => -1, 'note' => 'Oops'], $h)->assertStatus(422);
        $this->postJson('/api/v1/loyalty/adjust', ['customer_id' => $customer, 'points' => 20, 'note' => 'Birthday gift'], $h)->assertOk();
        $this->assertEquals(20, $this->getJson('/api/v1/loyalty', $h)->json('data.outstanding'));

        $this->deleteJson('/api/v1/coupons/' . $this->getJson('/api/v1/coupons', $h)->json('data.0.id'), [], $h)->assertStatus(422);

        // Segments and campaigns.
        $preview = $this->postJson('/api/v1/segments/preview', ['filters' => ['min_points' => 10]], $h)->assertOk();
        $this->assertEquals(1, $preview->json('data.count'));
        $segment = $this->postJson('/api/v1/segments', ['name' => 'Point holders', 'filters' => ['min_points' => 10, 'has_phone' => true]], $h)
            ->assertCreated()->assertJsonPath('data.customers_count', 1)->json('data.id');
        $this->get("/api/v1/segments/{$segment}/export", $h)->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8');
        $campaign = $this->postJson('/api/v1/campaigns', ['name' => 'Eid offer', 'channel' => 'sms', 'segment_id' => $segment, 'message' => 'Eid Mubarak!'], $h)
            ->assertCreated()->assertJsonPath('data.audience', 1)->json('data.id');
        $this->postJson("/api/v1/campaigns/{$campaign}/send", [], $h)->assertOk()->assertJsonPath('data.audience_count', 1);
        $this->putJson("/api/v1/campaigns/{$campaign}", ['name' => 'Changed'], $h)->assertStatus(422);

        $this->assertBooksBalance();
    }

    public function test_commission_is_earned_on_sales_and_paid_through_payroll(): void
    {
        [$userId, $staff] = $this->staff('seller@example.com', 'sales_staff');
        $employee = $this->postJson('/api/v1/employees', [
            'name' => 'Seller', 'employee_code' => 'S1', 'join_date' => '2026-01-01', 'basic_salary' => 10000, 'user_id' => $userId,
        ], $this->h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/commission-rules', ['employee_id' => $employee, 'rate' => 2], $this->h)->assertCreated();
        $this->postJson('/api/v1/commission-rules', ['employee_id' => $employee, 'rate' => 3], $this->h)->assertStatus(422);

        $order = $this->postJson('/api/v1/orders', [
            'complete' => true, 'items' => [['product_id' => $this->product, 'quantity' => 10]], 'payments' => [['amount' => 1000, 'method' => 'cash']],
        ], $staff)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/orders/{$order}/return", ['lines' => [['item_id' => $this->getJson("/api/v1/orders/{$order}", $this->h)->json('data.items.0.id'), 'quantity' => 5]]], $this->h)->assertOk();

        $summary = $this->getJson('/api/v1/commission/summary', $this->h)->assertOk();
        $this->assertEquals(10, $summary->json('data.rows.0.earned'));
        $this->assertEquals(10, $summary->json('data.rows.0.pending'));

        $run = $this->postJson('/api/v1/payroll', ['period' => now()->format('Y-m')], $this->h)->assertCreated()->json('data.id');
        $slip = collect($this->getJson("/api/v1/payroll/{$run}", $this->h)->json('data.payslips'))->firstWhere('employee_id', $employee);
        $this->assertEquals(10, (float) $slip['commission']);
        $this->assertEquals(10010, (float) $slip['gross']);
        $this->assertEquals(0, $this->getJson('/api/v1/commission/summary', $this->h)->json('data.rows.0.pending'));

        // Deleting the draft payroll hands the commission back for the next run.
        $this->deleteJson("/api/v1/payroll/{$run}", [], $this->h)->assertOk();
        $this->assertEquals(10, $this->getJson('/api/v1/commission/summary', $this->h)->json('data.rows.0.pending'));

        // Switching the CRM app off closes its doors.
        $apps = collect($this->getJson('/api/v1/apps', $this->h)->json('data.apps'))->where('enabled', true)->pluck('key')->all();
        $this->putJson('/api/v1/apps', ['apps' => array_values(array_diff($apps, ['crm']))], $this->h)->assertOk();
        $this->getJson('/api/v1/leads', $this->h)->assertForbidden();
        $this->getJson('/api/v1/quotations', $this->h)->assertForbidden();
    }
}
