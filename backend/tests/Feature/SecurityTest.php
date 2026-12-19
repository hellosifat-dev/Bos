<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/**
 * Access control, brute-force limits and the money paths that have to be
 * exact. Each test names the rule it holds the API to.
 */
class SecurityTest extends TestCase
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

    /** A staff member holding exactly these permissions (or a system role by slug); returns their headers. */
    private function staff(string $email, array|string $access): array
    {
        if (is_string($access)) {
            $roleId = Role::where('slug', $access)->where('is_system', true)->value('id');
        } else {
            $ids = Permission::whereIn('slug', $access)->pluck('id')->all();
            $roleId = $this->postJson('/api/v1/roles', ['name' => 'R ' . $email, 'permission_ids' => $ids], $this->h)
                ->assertCreated()->json('data.id');
        }

        $this->postJson('/api/v1/users', [
            'name' => 'Staff ' . $email, 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId,
        ], $this->h)->assertCreated();

        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])
            ->assertOk()->json('data.token');

        return ['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID']));
    }

    public function test_changing_a_business_needs_ownership_or_permission(): void
    {
        $cashier = $this->staff('cashier@example.com', 'cashier');
        $tenantOnly = array_diff_key($cashier, ['X-Business-ID' => 1]);

        $this->getJson("/api/v1/businesses/{$this->businessId}", $tenantOnly)->assertOk();
        $this->putJson("/api/v1/businesses/{$this->businessId}", ['name' => 'Hijacked'], $tenantOnly)->assertForbidden();
        $this->deleteJson("/api/v1/businesses/{$this->businessId}", [], $tenantOnly)->assertForbidden();
        $this->postJson("/api/v1/businesses/{$this->businessId}/setup/branding", [], $tenantOnly)->assertForbidden();

        $owner = array_diff_key($this->h, ['X-Business-ID' => 1]);
        $this->putJson("/api/v1/businesses/{$this->businessId}", ['name' => 'Renamed', 'business_type' => 'other'], $owner)
            ->assertOk()->assertJsonPath('data.name', 'Renamed');
    }

    public function test_roles_cannot_be_escalated_or_borrowed_across_businesses(): void
    {
        // A user manager who holds only user/role basics.
        $manager = $this->staff('manager@example.com', ['users.view', 'users.create', 'users.edit', 'roles.view', 'roles.create', 'roles.edit']);

        $superAdmin = Role::where('slug', 'super_admin')->value('id');
        $admin      = Role::where('slug', 'business_admin')->value('id');

        $new = fn (string $email, $role) => $this->postJson('/api/v1/users', [
            'name' => 'X', 'email' => $email, 'password' => 'whatever-123', 'role_id' => $role,
        ], $manager);

        $new('a@example.com', $superAdmin)->assertStatus(422)->assertJsonValidationErrors('role_id');
        $new('b@example.com', $admin)->assertStatus(422)->assertJsonValidationErrors('role_id');

        // ...nor build a stronger role and use that.
        $deleteAll = Permission::where('slug', 'businesses.delete')->value('id');
        $this->postJson('/api/v1/roles', ['name' => 'Sneaky', 'permission_ids' => [$deleteAll]], $manager)
            ->assertStatus(422)->assertJsonValidationErrors('permission_ids');

        // A custom role from another organisation is not assignable here.
        $other = $this->ownerWithBusiness('other-owner@example.com');
        $foreignRole = $this->postJson('/api/v1/roles', ['name' => 'Theirs', 'permission_ids' => []], $other)->json('data.id');
        $this->postJson('/api/v1/users', [
            'name' => 'Y', 'email' => 'c@example.com', 'password' => 'whatever-123', 'role_id' => $foreignRole,
        ], $this->h)->assertStatus(422)->assertJsonValidationErrors('role_id');
    }

    public function test_owner_account_is_protected_and_suspension_ends_sessions(): void
    {
        $manager = $this->staff('manager@example.com', ['users.view', 'users.edit', 'users.delete']);
        $ownerId = User::where('email', 'owner@example.com')->value('id');

        $this->putJson("/api/v1/users/{$ownerId}", ['password' => 'taken-over-123'], $manager)->assertForbidden();
        $this->putJson("/api/v1/users/{$ownerId}", ['status' => 'suspended'], $manager)->assertForbidden();
        $this->deleteJson("/api/v1/users/{$ownerId}", [], $manager)->assertStatus(422);

        $clerk = $this->staff('clerk@example.com', ['branches.view']);
        $this->getJson('/api/v1/branches', $clerk)->assertOk();

        $clerkId = User::where('email', 'clerk@example.com')->value('id');
        $this->putJson("/api/v1/users/{$clerkId}", ['status' => 'suspended'], $this->h)->assertOk();
        $this->getJson('/api/v1/branches', $clerk)->assertUnauthorized();
        $this->postJson('/api/v1/auth/login', ['email' => 'clerk@example.com', 'password' => 'staff-pass-123'])->assertStatus(422);
    }

    public function test_a_role_can_be_changed_through_user_update(): void
    {
        $clerkHeaders = $this->staff('clerk@example.com', ['branches.view']);
        $clerkId = User::where('email', 'clerk@example.com')->value('id');
        $cashier = Role::where('slug', 'cashier')->value('id');

        $this->putJson("/api/v1/users/{$clerkId}", ['role_id' => $cashier], $this->h)
            ->assertOk()->assertJsonPath('data.roles.0.slug', 'cashier');

        $perms = $this->getJson('/api/v1/auth/me', $clerkHeaders)->json('data.permissions');
        $this->assertContains('pos.create', $perms);
        $this->assertNotContains('branches.view', $perms);
    }

    public function test_login_and_code_endpoints_are_rate_limited(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => 'owner@example.com', 'password' => 'wrong'])->assertStatus(422);
        }
        $this->postJson('/api/v1/auth/login', ['email' => 'owner@example.com', 'password' => 'wrong'])
            ->assertStatus(429)->assertHeader('Retry-After')->assertJsonStructure(['message', 'retry_after']);
    }

    public function test_otps_are_hashed_and_resending_does_not_reset_the_guess_budget(): void
    {
        $this->postJson('/api/v1/auth/register', [
            'name' => 'New Person', 'email' => 'new@example.com',
            'password' => 'secret-pass-1', 'password_confirmation' => 'secret-pass-1',
        ])->assertCreated();

        $user = User::where('email', 'new@example.com')->first();
        $code = $this->latestOtp('new@example.com');
        $this->assertNotSame($code, $user->otps()->latest('id')->value('otp'), 'codes must not be stored in plain text');

        $guess = fn () => $this->postJson('/api/v1/auth/verify-otp', ['email' => 'new@example.com', 'code' => '000001', 'type' => 'email_verification']);
        for ($i = 0; $i < 5; $i++) {
            $guess()->assertStatus(422);
        }

        // A fresh code (new rate-limit window) still sits under the hourly lockout once failures pile up.
        $this->travel(2)->minutes();
        $this->postJson('/api/v1/auth/send-otp', ['email' => 'new@example.com', 'type' => 'email_verification'])->assertOk();
        for ($i = 0; $i < 5; $i++) {
            $guess()->assertStatus(422);
        }
        $this->travel(2)->minutes();
        $this->postJson('/api/v1/auth/send-otp', ['email' => 'new@example.com', 'type' => 'email_verification'])->assertOk();
        $fresh = $this->latestOtp('new@example.com');
        $this->postJson('/api/v1/auth/verify-otp', ['email' => 'new@example.com', 'code' => $fresh, 'type' => 'email_verification'])
            ->assertStatus(422); // locked for the hour even with the right code

        $this->travel(61)->minutes();
        $this->postJson('/api/v1/auth/send-otp', ['email' => 'new@example.com', 'type' => 'email_verification'])->assertOk();
        $this->postJson('/api/v1/auth/verify-otp', ['email' => 'new@example.com', 'code' => $this->latestOtp('new@example.com'), 'type' => 'email_verification'])
            ->assertOk();
    }

    public function test_two_factor_changes_need_the_password(): void
    {
        $this->postJson('/api/v1/auth/2fa/enable', [], $this->h)->assertStatus(422)->assertJsonValidationErrors('password');
        $this->postJson('/api/v1/auth/2fa/disable', ['code' => '123456'], $this->h)->assertStatus(422)->assertJsonValidationErrors('password');
    }

    public function test_salary_details_need_salary_permission(): void
    {
        $emp = $this->postJson('/api/v1/employees', [
            'name' => 'Rahim', 'employee_code' => 'E1', 'join_date' => '2026-01-01', 'basic_salary' => 5000, 'bank_account' => '123-456',
        ], $this->h)->assertCreated()->assertJsonPath('data.basic_salary', '5000.00')->json('data.id');

        $viewer = $this->staff('viewer@example.com', ['employees.view', 'employees.edit']);
        $row = $this->getJson("/api/v1/employees/{$emp}", $viewer)->assertOk()->json('data');
        $this->assertArrayNotHasKey('basic_salary', $row);
        $this->assertArrayNotHasKey('bank_account', $row);

        $this->putJson("/api/v1/employees/{$emp}", ['basic_salary' => 9999], $viewer)->assertStatus(422);
        $this->putJson("/api/v1/employees/{$emp}", ['name' => 'Rahim U'], $viewer)->assertOk();
    }

    public function test_reports_need_the_source_module_permission(): void
    {
        $reporter = $this->staff('reporter@example.com', ['reports.view', 'orders.view']);

        $this->getJson('/api/v1/reports/sales', $reporter)->assertOk();
        $this->getJson('/api/v1/reports/profit-loss', $reporter)->assertForbidden();
        $this->getJson('/api/v1/reports/balance-sheet', $reporter)->assertForbidden();
        $this->getJson('/api/v1/reports/expenses', $reporter)->assertForbidden();
    }

    public function test_staff_only_see_and_request_their_own_leave(): void
    {
        $staff = $this->staff('worker@example.com', 'employee');
        $workerId = User::where('email', 'worker@example.com')->value('id');

        $mine  = $this->postJson('/api/v1/employees', ['name' => 'Worker', 'employee_code' => 'W1', 'join_date' => '2026-01-01', 'user_id' => $workerId], $this->h)->json('data.id');
        $other = $this->postJson('/api/v1/employees', ['name' => 'Other', 'employee_code' => 'W2', 'join_date' => '2026-01-01'], $this->h)->json('data.id');

        $this->postJson('/api/v1/leave-requests', ['employee_id' => $other, 'type' => 'sick', 'start_date' => '2026-03-09', 'end_date' => '2026-03-09'], $staff)
            ->assertStatus(422);
        $this->postJson('/api/v1/leave-requests', ['employee_id' => $mine, 'type' => 'sick', 'start_date' => '2026-03-09', 'end_date' => '2026-03-09'], $staff)
            ->assertCreated();
        $this->postJson('/api/v1/leave-requests', ['employee_id' => $other, 'type' => 'sick', 'start_date' => '2026-03-10', 'end_date' => '2026-03-10'], $this->h)
            ->assertCreated();

        $this->getJson('/api/v1/leave-requests', $staff)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/leave-requests', $this->h)->assertOk()->assertJsonCount(2, 'data');

        // Attendance: own record, today only.
        $this->postJson('/api/v1/attendance', ['date' => today()->toDateString(), 'records' => [['employee_id' => $other, 'status' => 'present']]], $staff)->assertStatus(422);
        $this->postJson('/api/v1/attendance', ['date' => today()->toDateString(), 'records' => [['employee_id' => $mine, 'status' => 'present']]], $staff)->assertOk();
        $this->assertCount(1, $this->getJson('/api/v1/attendance', $staff)->json('data'));
    }

    public function test_the_person_who_enters_an_expense_cannot_approve_it(): void
    {
        $accounts = collect($this->getJson('/api/v1/accounts?all=1', $this->h)->json('data'))->keyBy('system_key');
        $accountant = $this->staff('accountant@example.com', 'accountant');

        $id = $this->postJson('/api/v1/expenses', [
            'date' => now()->toDateString(), 'account_id' => $accounts['general_expense']['id'],
            'payment_account_id' => $accounts['cash']['id'], 'amount' => 40,
        ], $accountant)->assertCreated()->json('data.id');

        $this->postJson("/api/v1/expenses/{$id}/approve", [], $accountant)->assertStatus(422);
        $this->postJson("/api/v1/expenses/{$id}/approve", [], $this->h)->assertOk();
        $this->postJson("/api/v1/expenses/{$id}/approve", [], $this->h)->assertStatus(422); // only once
    }

    public function test_order_discount_is_taken_before_tax(): void
    {
        $p = $this->postJson('/api/v1/products', ['name' => 'Lamp', 'sku' => 'LAMP', 'sell_price' => 100, 'cost_price' => 50, 'tax_rate' => 10, 'opening_stock' => 5], $this->h)
            ->json('data.id');

        $this->postJson('/api/v1/orders', ['items' => [['product_id' => $p, 'quantity' => 1]], 'discount' => 10], $this->h)
            ->assertCreated()
            ->assertJsonPath('data.subtotal', '100.00')
            ->assertJsonPath('data.discount_total', '10.00')
            ->assertJsonPath('data.tax_total', '9.00')   // 10% of 90, not of 100
            ->assertJsonPath('data.total', '99.00');
    }

    public function test_cancelling_a_draft_refunds_its_deposit(): void
    {
        $p = $this->postJson('/api/v1/products', ['name' => 'Desk', 'sku' => 'DESK', 'sell_price' => 50, 'cost_price' => 20, 'opening_stock' => 2], $this->h)
            ->json('data.id');

        $id = $this->postJson('/api/v1/orders', [
            'items' => [['product_id' => $p, 'quantity' => 1]], 'payments' => [['amount' => 20, 'method' => 'card']],
        ], $this->h)->assertCreated()->assertJsonPath('data.status', 'draft')->json('data.id');

        $this->postJson("/api/v1/orders/{$id}/cancel", [], $this->h)
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.payment_status', 'refunded')
            ->assertJsonPath('data.refunded_total', '20.00');

        // The ledger stays balanced: the deposit and its refund cancel out on receivables.
        $tb = $this->getJson('/api/v1/reports/trial-balance', $this->h)->assertOk();
        $this->assertEquals($tb->json('data.total_debit'), $tb->json('data.total_credit'));
    }

    public function test_payroll_is_prorated_for_mid_month_joiners(): void
    {
        $this->postJson('/api/v1/employees', [
            'name' => 'New Joiner', 'employee_code' => 'J1', 'join_date' => '2026-03-16', 'basic_salary' => 2200,
        ], $this->h)->assertCreated();

        $run = $this->postJson('/api/v1/payroll', ['period' => '2026-03'], $this->h)->assertCreated()->json('data.id');
        $slip = $this->getJson("/api/v1/payroll/{$run}", $this->h)->json('data.payslips.0');

        // March 2026 has 22 working days; 16-31 March holds 12 of them.
        $this->assertEquals(12, (float) $slip['working_days']);
        $this->assertEquals(1200.00, (float) $slip['basic']);
    }

    public function test_bad_branch_header_and_huge_pages_are_handled(): void
    {
        $this->postJson('/api/v1/categories', ['name' => 'Snacks'], $this->h + ['X-Branch-ID' => '999999'])->assertCreated();
        $this->getJson('/api/v1/users?per_page=5000', $this->h)->assertOk()->assertJsonPath('meta.per_page', 100);
        $this->getJson('/api/v1/branches?per_page=5000', $this->h)->assertOk()->assertJsonPath('meta.per_page', 100);
    }

    public function test_only_one_headquarters_per_business(): void
    {
        $hq = $this->getJson('/api/v1/branches', $this->h)->json('data.0.id');
        $b  = $this->postJson('/api/v1/branches', ['name' => 'Second', 'code' => 'B2'], $this->h)->assertCreated()->json('data.id');

        $this->putJson("/api/v1/branches/{$hq}", ['is_headquarters' => false], $this->h)->assertStatus(422);
        $this->putJson("/api/v1/branches/{$b}", ['is_headquarters' => true], $this->h)->assertOk();

        $flags = collect($this->getJson('/api/v1/branches', $this->h)->json('data'))->pluck('is_headquarters', 'id');
        $this->assertSame(1, $flags->filter()->count());
        $this->assertTrue((bool) $flags[$b]);
    }
}
