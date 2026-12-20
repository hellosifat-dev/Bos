<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\Business;
use App\Models\Role;
use App\Models\User;
use App\Services\AccountingService;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/**
 * The super-app foundations: apps that follow the business types, apps the
 * owner switches off, job roles, notifications, the approvals inbox and search.
 */
class SuperAppTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;
    private int $businessId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        $this->h = $this->ownerWithBusiness();
        $this->businessId = (int) $this->h['X-Business-ID'];
    }

    /** A staff member with a system role; returns [headers, user id]. */
    private function staff(string $email, string $role): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $id = $this->postJson('/api/v1/users', [
            'name' => 'Staff ' . $email, 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId,
        ], $this->h)->assertCreated()->json('data.id');
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');

        return [['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID'])), (int) $id];
    }

    private function enabledApps(array $h): array
    {
        return collect($this->getJson('/api/v1/apps', $h)->assertOk()->json('data.apps'))->where('enabled', true)->pluck('key')->all();
    }

    public function test_apps_follow_the_business_types_and_several_types_can_be_chosen(): void
    {
        $this->assertContains('sales', $this->enabledApps($this->h));

        // A corporate office has no shop: no POS, products or stock.
        \App\Models\Tenant::query()->update(['max_businesses' => -1]);
        $tenantHeaders = array_diff_key($this->h, ['X-Business-ID' => 1]);
        $office = $this->postJson('/api/v1/businesses', [
            'name' => 'Head Office', 'business_types' => ['corporate'],
            'country' => 'US', 'currency' => 'USD', 'timezone' => 'UTC',
        ], $tenantHeaders)->assertCreated();
        $this->assertSame(['corporate'], $office->json('data.business_types'));
        $oh = $tenantHeaders + ['X-Business-ID' => $office->json('data.id')];

        $apps = $this->enabledApps($oh);
        $this->assertContains('hr', $apps);
        $this->assertNotContains('sales', $apps);
        $this->getJson('/api/v1/pos/products', $oh)->assertForbidden();
        $this->assertNotContains('pos.view', $this->getJson('/api/v1/auth/me', $oh)->json('data.permissions'));

        // Adding a second type brings its apps.
        $this->putJson('/api/v1/businesses/' . $office->json('data.id'), ['business_types' => ['corporate', 'retail']], $tenantHeaders)->assertOk();
        $this->assertContains('sales', $this->enabledApps($oh));
        $this->getJson('/api/v1/pos/products', $oh)->assertOk();

        $this->postJson('/api/v1/businesses', ['name' => 'Bad', 'business_types' => ['spaceport'], 'country' => 'US', 'currency' => 'USD', 'timezone' => 'UTC'], $tenantHeaders)
            ->assertStatus(422);
    }

    public function test_a_switched_off_app_is_closed_for_everyone(): void
    {
        $this->getJson('/api/v1/employees', $this->h)->assertOk();

        $all = $this->enabledApps($this->h);
        $this->putJson('/api/v1/apps', ['apps' => array_values(array_diff($all, ['hr']))], $this->h)->assertOk();

        $this->getJson('/api/v1/employees', $this->h)->assertForbidden()->assertJsonFragment(['success' => false]);
        $this->assertNotContains('employees.view', $this->getJson('/api/v1/auth/me', $this->h)->json('data.permissions'));
        $this->getJson('/api/v1/products', $this->h)->assertOk(); // other apps keep working

        // Staff cannot change apps.
        [$cashier] = $this->staff('cashier@example.com', 'cashier');
        $this->putJson('/api/v1/apps', ['apps' => $all], $cashier)->assertForbidden();

        // Back to the defaults of the business types.
        $this->putJson('/api/v1/apps', ['apps' => [], 'reset' => true], $this->h)->assertOk();
        $this->getJson('/api/v1/employees', $this->h)->assertOk();
    }

    public function test_job_roles_see_only_their_own_area(): void
    {
        [$hr] = $this->staff('hr@example.com', 'hr_manager');
        $this->getJson('/api/v1/employees', $hr)->assertOk();
        $this->getJson('/api/v1/payroll', $hr)->assertOk();
        $this->getJson('/api/v1/orders', $hr)->assertForbidden();
        $this->getJson('/api/v1/accounts', $hr)->assertForbidden();

        [$store] = $this->staff('store@example.com', 'store_keeper');
        $this->getJson('/api/v1/inventory', $store)->assertOk();
        $this->getJson('/api/v1/employees', $store)->assertForbidden();

        foreach (['purchase_manager', 'marketing_manager', 'sales_executive', 'office_admin', 'support_agent', 'receptionist'] as $slug) {
            $this->assertTrue(Role::where('slug', $slug)->where('is_system', true)->exists(), $slug);
        }
        $this->assertGreaterThan(0, Role::where('slug', 'marketing_manager')->first()->permissions()->where('module', 'marketing')->count());
    }

    public function test_requests_reach_the_approvers_inbox_and_the_answer_reaches_the_requester(): void
    {
        [$staff, $staffId] = $this->staff('rahim@example.com', 'employee');
        $emp = $this->postJson('/api/v1/employees', [
            'name' => 'Rahim', 'employee_code' => 'E001', 'join_date' => '2026-01-01', 'user_id' => $staffId,
        ], $this->h)->assertCreated()->json('data.id');

        $this->postJson('/api/v1/leave-requests', [
            'employee_id' => $emp, 'type' => 'annual', 'start_date' => '2026-03-02', 'end_date' => '2026-03-03', 'reason' => 'Family visit',
        ], $staff)->assertCreated();

        // The owner hears about it and finds it in the inbox.
        $n = $this->getJson('/api/v1/notifications', $this->h)->assertOk();
        $this->assertSame(1, $n->json('meta.unread'));
        $this->assertStringContainsString('Rahim', $n->json('data.0.title'));

        $inbox = $this->getJson('/api/v1/approvals', $this->h)->assertOk()->json('data');
        $this->assertCount(1, $inbox);
        $this->assertSame('leave', $inbox[0]['type']);
        $this->postJson('/api/v1/' . $inbox[0]['approve'], [], $this->h)->assertOk();
        $this->assertCount(0, $this->getJson('/api/v1/approvals', $this->h)->json('data'));

        // The employee is told, and only sees their own notifications.
        $mine = $this->getJson('/api/v1/notifications', $staff)->assertOk();
        $this->assertSame('Your leave was approved', $mine->json('data.0.title'));
        $this->postJson('/api/v1/notifications/read-all', [], $staff)->assertOk();
        $this->assertSame(0, $this->getJson('/api/v1/notifications', $staff)->json('meta.unread'));
        $this->postJson('/api/v1/notifications/' . $n->json('data.0.id') . '/read', [], $staff)->assertNotFound();

        // Staff without approval rights get an empty inbox.
        $this->assertCount(0, $this->getJson('/api/v1/approvals', $staff)->json('data'));
    }

    public function test_an_expense_waits_in_the_inbox_until_someone_else_approves_it(): void
    {
        [$accountant] = $this->staff('acc@example.com', 'accountant');
        $accounts = collect($this->getJson('/api/v1/accounts?all=1', $this->h)->json('data'))->keyBy('system_key');

        $this->postJson('/api/v1/expenses', [
            'date' => '2026-03-02', 'account_id' => $accounts['general_expense']['id'],
            'payment_account_id' => $accounts['cash']['id'], 'amount' => 120, 'payee' => 'Stationers',
        ], $accountant)->assertCreated();

        $this->assertCount(0, $this->getJson('/api/v1/approvals', $accountant)->json('data')); // not their own
        $inbox = $this->getJson('/api/v1/approvals', $this->h)->json('data');
        $this->assertSame('expense', $inbox[0]['type']);
        $this->assertEquals(120, $inbox[0]['amount']);
        $this->postJson('/api/v1/' . $inbox[0]['approve'], [], $this->h)->assertOk();
        $this->assertSame('Your expense was approved', $this->getJson('/api/v1/notifications', $accountant)->json('data.0.title'));
    }

    public function test_search_finds_records_the_user_may_see(): void
    {
        $this->postJson('/api/v1/customers', ['name' => 'Karim Uddin', 'phone' => '01711'], $this->h)->assertCreated();
        $this->postJson('/api/v1/employees', ['name' => 'Karima Begum', 'employee_code' => 'E9', 'join_date' => '2026-01-01'], $this->h)->assertCreated();

        $types = collect($this->getJson('/api/v1/search?q=kari', $this->h)->assertOk()->json('data'))->pluck('type')->all();
        $this->assertContains('Customer', $types);
        $this->assertContains('Employee', $types);

        [$cashier] = $this->staff('cashier@example.com', 'cashier');
        $types = collect($this->getJson('/api/v1/search?q=kari', $cashier)->json('data'))->pluck('type')->all();
        $this->assertNotContains('Employee', $types);
        $this->assertSame([], $this->getJson('/api/v1/search?q=k', $this->h)->json('data'));
    }

    public function test_an_existing_chart_gains_the_new_system_accounts(): void
    {
        $business = Business::find($this->businessId);
        Account::withoutGlobalScopes()->where('business_id', $business->id)->whereIn('system_key', ['fixed_assets', 'service_revenue'])->delete();

        $account = app(AccountingService::class)->account($business, 'fixed_assets');
        $this->assertSame('Fixed Assets', $account->name);
        $this->assertSame(
            count(AccountingService::DEFAULT_CHART),
            Account::withoutGlobalScopes()->where('business_id', $business->id)->count(),
        );
    }
}
