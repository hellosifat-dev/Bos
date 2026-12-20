<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\Stock;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Restaurant tables and kitchen, and service appointments. */
class RestaurantServiceTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        Carbon::setTestNow('2026-12-14 10:00:00');
        $this->h = $this->ownerWithBusiness();
        $this->switchApps(['restaurant', 'appointments'], true);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function switchApps(array $keys, bool $on): void
    {
        $apps = collect($this->getJson('/api/v1/apps', $this->h)->json('data.apps'))->where('enabled', true)->pluck('key');
        $apps = $on ? $apps->merge($keys)->unique() : $apps->reject(fn ($k) => in_array($k, $keys, true));
        $this->putJson('/api/v1/apps', ['apps' => $apps->values()->all()], $this->h)->assertOk();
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
        return $this->postJson('/api/v1/products', $data, $this->h)->assertCreated()->json('data.id');
    }

    public function test_tables_tabs_kitchen_and_split_bill(): void
    {
        $h = $this->h;
        [$waiter, $waiterId] = $this->staff('waiter@example.com', 'waiter', 'Rafi Hasan');
        [$cook] = $this->staff('cook@example.com', 'kitchen_staff', 'Kamal Cook');

        $biryani = $this->product(['name' => 'Chicken biryani', 'sku' => 'BIR', 'sell_price' => 300, 'cost_price' => 120, 'tax_rate' => 5, 'track_stock' => false,
            'options' => [['name' => 'Extra egg', 'price' => 30], ['name' => 'Borhani', 'price' => 60]]]);
        $cola = $this->product(['name' => 'Cola', 'sku' => 'COLA', 'sell_price' => 50, 'cost_price' => 25, 'opening_stock' => 20]);

        $t1 = $this->postJson('/api/v1/dining-tables', ['name' => 'T1', 'area' => 'Main hall', 'seats' => 4], $h)->assertCreated()->json('data.id');
        $t2 = $this->postJson('/api/v1/dining-tables', ['name' => 'T2', 'area' => 'Main hall', 'seats' => 2], $h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/dining-tables', ['name' => 'T3'], $waiter)->assertForbidden(); // setting up tables is a manager's job

        // The waiter seats three guests at T1; the table cannot get a second tab.
        $tab = $this->postJson('/api/v1/tabs', ['table_id' => $t1, 'guests' => 3], $waiter)->assertCreated()
            ->assertJsonPath('data.number', 'TAB-00001')->assertJsonPath('data.waiter_id', $waiterId)->json('data.id');
        $this->postJson('/api/v1/tabs', ['table_id' => $t1], $waiter)->assertStatus(422)->assertJsonPath('errors.table_id.0', 'T1 already has an open tab.');

        // Two biryanis with an egg, two colas; an unknown add-on is refused.
        $this->postJson("/api/v1/tabs/{$tab}/items", ['items' => [['product_id' => $biryani, 'quantity' => 1, 'options' => ['Free dessert']]]], $waiter)->assertStatus(422);
        $res = $this->postJson("/api/v1/tabs/{$tab}/items", ['items' => [
            ['product_id' => $biryani, 'quantity' => 2, 'options' => ['Extra egg'], 'note' => 'Less spicy'],
            ['product_id' => $cola, 'quantity' => 2],
        ]], $waiter)->assertOk();
        $this->assertSame('330.00', $res->json('data.items.0.unit_price'));
        $this->assertSame(2, $res->json('data.totals.unsent'));
        $this->assertEquals(round(660 * 1.05 + 100, 2), $res->json('data.totals.due'));

        // Nothing reaches the kitchen until it is sent.
        $this->assertSame([], $this->getJson('/api/v1/kitchen', $cook)->assertOk()->json('data'));
        $this->postJson("/api/v1/tabs/{$tab}/send", [], $waiter)->assertOk()->assertJsonPath('message', '2 dishes sent to the kitchen.');
        $this->postJson("/api/v1/tabs/{$tab}/send", [], $waiter)->assertStatus(422);
        $ticket = $this->getJson('/api/v1/kitchen', $cook)->assertOk()->json('data.0');
        $this->assertSame('T1', $ticket['name']);
        $this->assertSame('Less spicy', $ticket['items'][0]['note']);
        [$birItem, $colaItem] = array_column($ticket['items'], 'id');

        // The kitchen cooks; the waiter serves. Each side keeps to its own buttons.
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'served'], $cook)->assertForbidden();
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'ready'], $waiter)->assertForbidden();
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'preparing'], $cook)->assertOk();
        $this->putJson("/api/v1/tab-items/{$colaItem}/status", ['status' => 'ready'], $cook)->assertOk();
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'served'], $waiter)->assertStatus(422); // not ready yet
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'ready'], $cook)->assertOk();
        $titles = collect($this->getJson('/api/v1/notifications', $waiter)->json('data'))->pluck('title')->all();
        $this->assertContains('T1: food is ready', $titles);
        $this->putJson("/api/v1/tab-items/{$birItem}/status", ['status' => 'served'], $waiter)->assertOk();

        // The floor shows T1 busy, T2 free.
        $floor = collect($this->getJson('/api/v1/floor', $waiter)->assertOk()->json('data.tables'))->keyBy('name');
        $this->assertSame(3, $floor['T1']['tab']['guests']);
        $this->assertNull($floor['T2']['tab']);

        // They move to T2, then split the bill: one guest pays for the colas, the rest pay the biryanis.
        $this->postJson("/api/v1/tabs/{$tab}/move", ['table_id' => $t2], $waiter)->assertOk()->assertJsonPath('message', 'Moved to T2.');
        $this->postJson("/api/v1/tabs/{$tab}/pay", ['item_ids' => [$colaItem], 'payments' => [['amount' => 50, 'method' => 'cash']]], $waiter)
            ->assertStatus(422); // 2 colas are 100
        $this->postJson("/api/v1/tabs/{$tab}/pay", ['item_ids' => [$colaItem], 'payments' => [['amount' => 100, 'method' => 'cash']], 'tendered' => 500], $waiter)
            ->assertOk()->assertJsonPath('message', 'Payment taken.')->assertJsonPath('change', 400);
        $this->postJson("/api/v1/tabs/{$tab}/pay", ['item_ids' => [$colaItem], 'payments' => [['amount' => 100, 'method' => 'cash']]], $waiter)->assertStatus(422);
        $last = $this->postJson("/api/v1/tabs/{$tab}/pay", ['payments' => [['amount' => 693, 'method' => 'card']]], $waiter)
            ->assertOk()->assertJsonPath('message', 'Paid in full. The table is free.');
        $this->assertSame('693.00', $last->json('data.order.total'));
        $this->assertSame('closed', $last->json('data.tab.status'));
        $this->assertSame('T2, TAB-00001, 3 guests', $last->json('data.order.notes'));

        // The sale went through the till: stock fell and the tab is in today's history.
        $this->assertEquals(18, (float) Stock::where('product_id', $cola)->sum('quantity'));
        $this->assertSame('TAB-00001', $this->getJson('/api/v1/tabs/history', $h)->assertOk()->json('data.0.number'));
        $this->assertNull(collect($this->getJson('/api/v1/floor', $h)->json('data.tables'))->firstWhere('name', 'T2')['tab']);

        // A takeaway tab with nothing paid can be cancelled.
        $take = $this->postJson('/api/v1/tabs', ['label' => 'Nadia, pick-up 8pm'], $waiter)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/tabs/{$take}/items", ['items' => [['product_id' => $cola, 'quantity' => 1]], 'send' => true], $waiter)->assertOk();
        $this->assertSame('Nadia, pick-up 8pm (takeaway)', $this->getJson('/api/v1/floor', $h)->json('data.takeaway.0.name'));
        $this->postJson("/api/v1/tabs/{$take}/cancel", [], $waiter)->assertForbidden();
        $this->postJson("/api/v1/tabs/{$take}/cancel", [], $h)->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame([], $this->getJson('/api/v1/kitchen', $cook)->json('data'));
    }

    public function test_appointments_with_staff_clashes_and_checkout(): void
    {
        $h = $this->h;
        [$desk] = $this->staff('desk@example.com', 'receptionist', 'Lima Desk');
        [$stylist, $stylistId] = $this->staff('nila@example.com', 'service_staff', 'Nila Stylist');

        $cut = $this->product(['name' => 'Haircut', 'sku' => 'CUT', 'type' => 'service', 'sell_price' => 500, 'duration_minutes' => 45]);
        $shampoo = $this->product(['name' => 'Shampoo', 'sku' => 'SHAM', 'sell_price' => 250, 'opening_stock' => 5]);
        $notService = $shampoo;

        $this->putJson('/api/v1/appointments/settings', ['opens' => '10:00', 'closes' => '19:00', 'staff_ids' => [$stylistId]], $desk)->assertForbidden();
        $this->putJson('/api/v1/appointments/settings', ['opens' => '10:00', 'closes' => '19:00', 'staff_ids' => [$stylistId]], $h)->assertOk();

        // Only services can be booked; the length comes from the service.
        $this->postJson('/api/v1/appointments', ['product_id' => $notService, 'staff_id' => $stylistId, 'starts_at' => '2026-12-15T11:00:00Z', 'contact_name' => 'Rumi'], $desk)->assertStatus(422);
        $a = $this->postJson('/api/v1/appointments', ['product_id' => $cut, 'staff_id' => $stylistId, 'starts_at' => '2026-12-15T11:00:00Z', 'contact_name' => 'Rumi', 'contact_phone' => '01711'], $desk)
            ->assertCreated()->assertJsonPath('data.status', 'booked')->assertJsonPath('data.price', '500.00');
        $this->assertSame('2026-12-15 11:45:00', Carbon::parse($a->json('data.ends_at'))->format('Y-m-d H:i:s'));
        $id = $a->json('data.id');
        $this->assertContains('New booking: Haircut', collect($this->getJson('/api/v1/notifications', $stylist)->json('data'))->pluck('title')->all());

        // The same stylist cannot be double-booked; back-to-back is fine.
        $this->postJson('/api/v1/appointments', ['product_id' => $cut, 'staff_id' => $stylistId, 'starts_at' => '2026-12-15T11:30:00Z', 'contact_name' => 'Tania'], $desk)
            ->assertStatus(422)->assertJsonPath('errors.starts_at.0', 'Nila is booked 11:00 AM to 11:45 AM (Haircut). Pick another time or person.');
        $second = $this->postJson('/api/v1/appointments', ['product_id' => $cut, 'staff_id' => $stylistId, 'starts_at' => '2026-12-15T11:45:00Z', 'contact_name' => 'Tania'], $desk)->assertCreated()->json('data.id');

        // A cancelled booking frees the slot; moving another into a taken slot is refused.
        $this->putJson("/api/v1/appointments/{$second}", ['status' => 'cancelled'], $desk)->assertOk();
        $this->postJson('/api/v1/appointments', ['product_id' => $cut, 'staff_id' => $stylistId, 'starts_at' => '2026-12-15T12:00:00Z', 'contact_name' => 'Joya'], $desk)->assertCreated();
        $this->putJson("/api/v1/appointments/{$second}", ['status' => 'booked'], $desk)->assertStatus(422);

        // The day view for the front desk.
        $day = $this->getJson('/api/v1/appointments/day?date=2026-12-15', $stylist)->assertOk();
        $this->assertSame('10:00', $day->json('data.opens'));
        $this->assertSame([$stylistId], array_column($day->json('data.staff'), 'id'));
        $this->assertSame(2, $day->json('data.summary.bookings'));
        $this->assertEquals(1000, $day->json('data.summary.expected'));

        // The stylist marks arrival but cannot take money; completing only comes from checkout.
        $this->putJson("/api/v1/appointments/{$id}", ['status' => 'arrived'], $stylist)->assertOk();
        $this->putJson("/api/v1/appointments/{$id}", ['status' => 'completed'], $stylist)->assertStatus(422)->assertJsonPath('errors.status.0', 'Take payment to complete the visit.');
        $this->postJson("/api/v1/appointments/{$id}/checkout", ['payments' => [['amount' => 750, 'method' => 'cash']]], $stylist)->assertForbidden();

        $paid = $this->postJson("/api/v1/appointments/{$id}/checkout", [
            'items' => [['product_id' => $shampoo, 'quantity' => 1]], 'payments' => [['amount' => 750, 'method' => 'mobile']],
        ], $desk)->assertOk()->assertJsonPath('data.appointment.status', 'completed');
        $this->assertSame('750.00', $paid->json('data.order.total'));
        $this->assertEquals(4, (float) Stock::where('product_id', $shampoo)->sum('quantity'));
        $this->postJson("/api/v1/appointments/{$id}/checkout", ['payments' => [['amount' => 500, 'method' => 'cash']]], $desk)->assertStatus(422);
        $this->putJson("/api/v1/appointments/{$id}", ['starts_at' => '2026-12-16T11:00:00Z'], $desk)->assertStatus(422);
        $this->deleteJson("/api/v1/appointments/{$id}", [], $h)->assertStatus(422);
    }

    public function test_switching_the_apps_off_closes_their_screens(): void
    {
        $this->switchApps(['restaurant', 'appointments'], false);
        $this->getJson('/api/v1/floor', $this->h)->assertForbidden();
        $this->getJson('/api/v1/kitchen', $this->h)->assertForbidden();
        $this->getJson('/api/v1/appointments/day', $this->h)->assertForbidden();
    }
}
