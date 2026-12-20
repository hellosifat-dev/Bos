<?php

namespace Tests\Feature;

use App\Models\Role;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Support desk: tickets, answer-by times, replies and notes, staff requests. */
class SupportTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        Carbon::setTestNow('2026-12-14 04:00:00');   // 10:00 in Dhaka
        $this->h = $this->ownerWithBusiness();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** A staff member with a system role. Returns [headers, userId]. */
    private function staff(string $email, string $role, string $name): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $userId = $this->postJson('/api/v1/users', ['name' => $name, 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId], $this->h)->assertCreated()->json('data.id');
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');
        return [['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID'])), (int) $userId];
    }

    private function unread(array $h): array
    {
        return collect($this->getJson('/api/v1/notifications', $h)->assertOk()->json('data'))->where('read_at', null)->pluck('title')->all();
    }

    private function ids(string $url, array $h): array
    {
        return array_column($this->getJson($url, $h)->assertOk()->json('data'), 'number');
    }

    public function test_tickets_answer_by_times_replies_notes_and_overview(): void
    {
        $h = $this->h;
        [$agent, $agentId] = $this->staff('agent@example.com', 'support_agent', 'Mitu Akter');
        [$lead] = $this->staff('lead@example.com', 'support_manager', 'Sabbir Hasan');

        // The owner sets the desk up: 2 hours for urgent tickets, and a category with its own time and owner.
        $this->putJson('/api/v1/support/settings', ['sla_hours' => ['urgent' => 2, 'high' => 8, 'normal' => 24, 'low' => 72]], $h)
            ->assertOk()->assertJsonPath('data.sla_hours.urgent', 2);
        $delivery = $this->postJson('/api/v1/ticket-categories', ['name' => 'Delivery', 'sla_hours' => 6, 'default_assignee_id' => $agentId], $h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/ticket-categories', ['name' => 'Delivery'], $h)->assertStatus(422);
        $customer = $this->postJson('/api/v1/customers', ['name' => 'Nusrat Jahan', 'phone' => '01711000000'], $h)->assertCreated()->json('data.id');

        // A delivery ticket goes to the category's owner, due in the category's 6 hours.
        $t1 = $this->postJson('/api/v1/tickets', [
            'subject' => 'Parcel not arrived', 'category_id' => $delivery, 'customer_id' => $customer, 'channel' => 'phone', 'contact_name' => 'Nusrat Jahan',
        ], $h)->assertCreated()->assertJsonPath('data.number', 'TKT-00001')->assertJsonPath('data.assignee_id', $agentId)
            ->assertJsonPath('data.status', 'open')->json('data');
        $this->assertTrue(Carbon::parse($t1['due_at'])->equalTo(now()->addHours(6)));
        $this->assertContains('Ticket for you: TKT-00001', $this->unread($agent));

        // An urgent ticket with no category waits for someone; the team hears about it.
        $t2 = $this->postJson('/api/v1/tickets', ['subject' => 'Card charged twice', 'priority' => 'urgent', 'customer_id' => $customer], $h)
            ->assertCreated()->assertJsonPath('data.assignee_id', null)->json('data');
        $this->assertTrue(Carbon::parse($t2['due_at'])->equalTo(now()->addHours(2)));
        $this->assertContains('New ticket TKT-00002: Card charged twice', $this->unread($agent));

        $this->assertSame(['TKT-00002'], $this->ids('/api/v1/tickets?view=unassigned', $agent));
        $this->assertSame(['TKT-00001'], $this->ids('/api/v1/tickets?view=mine', $agent));
        $this->assertSame(['TKT-00002', 'TKT-00001'], $this->ids('/api/v1/tickets?view=open', $agent));   // soonest due first

        // The agent answers the customer, then leaves a note for the team. Only the reply counts as a response.
        $this->postJson("/api/v1/tickets/{$t1['id']}/messages", ['body' => 'Your parcel left Dhaka this morning.'], $agent)->assertCreated();
        $this->postJson("/api/v1/tickets/{$t1['id']}/messages", ['body' => 'Courier says Tuesday.', 'note' => true], $agent)->assertCreated();
        $this->putJson("/api/v1/tickets/{$t1['id']}", ['status' => 'pending'], $agent)->assertOk()->assertJsonPath('data.status', 'pending');
        $show = $this->getJson("/api/v1/tickets/{$t1['id']}", $agent)->assertOk()->json('data');
        $this->assertNotNull($show['first_response_at']);
        $this->assertSame(['event', 'reply', 'note', 'event'], array_column($show['messages'], 'kind'));
        $this->assertSame('Status: Waiting on customer.', $show['messages'][3]['body']);
        $this->assertSame(['TKT-00002'], array_column($show['customer_tickets'], 'number'));

        // Three hours on, the urgent ticket is late.
        $this->travel(3)->hours();
        $this->assertSame(['TKT-00002'], $this->ids('/api/v1/tickets?view=overdue', $agent));
        $sum = $this->getJson('/api/v1/support/summary', $agent)->assertOk()->json('data');
        $this->assertSame([2, 1, 1, 1, 1], [$sum['open'], $sum['pending'], $sum['unassigned'], $sum['overdue'], $sum['mine']]);
        $this->assertSame(0, $sum['first_response_mins']);

        // Taking it and lowering the priority moves the answer-by time; the new owner hears about it.
        $this->putJson("/api/v1/tickets/{$t2['id']}", ['assignee_id' => $agentId, 'priority' => 'high'], $lead)->assertOk()
            ->assertJsonPath('data.is_overdue', false);
        $this->assertContains('Ticket for you: TKT-00002', $this->unread($agent));
        $this->putJson("/api/v1/tickets/{$t2['id']}", ['status' => 'resolved'], $agent)->assertOk()->assertJsonPath('data.status', 'resolved');
        $sum = $this->getJson('/api/v1/support/summary', $agent)->json('data');
        $this->assertSame([1, 0, 1, 100], [$sum['open'], $sum['overdue'], $sum['resolved_7d'], $sum['on_time_rate']]);
        $this->assertSame(1, collect($sum['by_agent'])->firstWhere('user.id', $agentId)['resolved']);

        // Reopening clears the resolved time; closing keeps it.
        $this->putJson("/api/v1/tickets/{$t2['id']}", ['status' => 'open'], $agent)->assertOk()->assertJsonPath('data.resolved_at', null);
        $this->putJson("/api/v1/tickets/{$t2['id']}", ['status' => 'closed'], $agent)->assertOk()->assertJsonPath('data.status', 'closed');
        $this->assertNotNull($this->getJson("/api/v1/tickets/{$t2['id']}", $agent)->json('data.resolved_at'));

        // Search, customer history and filters.
        $this->assertSame('TKT-00001 · Parcel not arrived', collect($this->getJson('/api/v1/search?q=parcel', $agent)->json('data'))->firstWhere('type', 'Ticket')['title']);
        $this->assertCount(2, $this->getJson("/api/v1/tickets?customer_id={$customer}", $agent)->json('data'));
        $this->assertSame(['TKT-00002'], $this->ids('/api/v1/tickets?view=done', $agent));

        // Agents work tickets; only managers change the desk's settings or delete tickets.
        $this->putJson('/api/v1/support/settings', ['sla_hours' => ['urgent' => 1, 'high' => 8, 'normal' => 24, 'low' => 72]], $agent)->assertForbidden();
        $this->postJson('/api/v1/ticket-categories', ['name' => 'Billing'], $agent)->assertForbidden();
        $this->deleteJson("/api/v1/tickets/{$t2['id']}", [], $agent)->assertForbidden();
        $this->postJson('/api/v1/ticket-categories', ['name' => 'Billing'], $lead)->assertCreated();
        $this->deleteJson("/api/v1/tickets/{$t2['id']}", [], $lead)->assertOk();
        $this->getJson("/api/v1/tickets/{$t2['id']}", $agent)->assertNotFound();

        // Deleted tickets keep their number: the next one does not reuse it.
        $this->postJson('/api/v1/tickets', ['subject' => 'Wrong size'], $h)->assertCreated()->assertJsonPath('data.number', 'TKT-00003');
    }

    public function test_staff_raise_requests_and_follow_the_answers_without_seeing_notes(): void
    {
        $h = $this->h;
        [$agent, $agentId] = $this->staff('agent@example.com', 'support_agent', 'Mitu Akter');
        [$emp] = $this->staff('rafi@example.com', 'employee', 'Rafi Islam');
        [$other] = $this->staff('other@example.com', 'employee', 'Someone Else');

        $it = $this->postJson('/api/v1/ticket-categories', ['name' => 'IT help', 'internal' => true], $h)->assertCreated()->json('data.id');
        $delivery = $this->postJson('/api/v1/ticket-categories', ['name' => 'Delivery'], $h)->assertCreated()->json('data.id');

        // Staff see only the categories meant for them.
        $this->assertSame(['IT help'], array_column($this->getJson('/api/v1/me/requests/categories', $emp)->assertOk()->json('data'), 'name'));
        $this->postJson('/api/v1/me/requests', ['subject' => 'Parcel', 'category_id' => $delivery], $emp)->assertStatus(422);

        $req = $this->postJson('/api/v1/me/requests', ['subject' => 'Laptop will not charge', 'category_id' => $it, 'description' => 'Since this morning.'], $emp)
            ->assertCreated()->assertJsonPath('data.kind', 'internal')->assertJsonPath('data.channel', 'internal')->json('data.id');
        $this->assertContains('New ticket TKT-00001: Laptop will not charge', $this->unread($agent));

        // Only the person who asked sees it; the queue stays closed to them.
        $this->assertCount(1, $this->getJson('/api/v1/me/requests', $emp)->json('data'));
        $this->assertCount(0, $this->getJson('/api/v1/me/requests', $other)->json('data'));
        $this->getJson("/api/v1/me/requests/{$req}", $other)->assertNotFound();
        $this->getJson('/api/v1/tickets', $emp)->assertForbidden();

        // The agent takes it, notes something for the team and answers. Rafi sees the answer, not the note.
        $this->putJson("/api/v1/tickets/{$req}", ['assignee_id' => $agentId], $agent)->assertOk();
        $this->postJson("/api/v1/tickets/{$req}/messages", ['body' => 'Charger is probably dead.', 'note' => true], $agent)->assertCreated();
        $this->postJson("/api/v1/tickets/{$req}/messages", ['body' => 'Bring it to the office desk at 3pm.'], $agent)->assertCreated();
        $this->assertContains('Reply on your request TKT-00001', $this->unread($emp));
        $mine = $this->getJson("/api/v1/me/requests/{$req}", $emp)->assertOk()->json('data');
        $this->assertNotContains('note', array_column($mine['messages'], 'kind'));
        $this->assertContains('Bring it to the office desk at 3pm.', array_column($mine['messages'], 'body'));

        // Resolved: Rafi is told. His reply reopens it and reaches the agent.
        $this->putJson("/api/v1/tickets/{$req}", ['status' => 'resolved'], $agent)->assertOk();
        $this->assertContains('Your request TKT-00001 is resolved', $this->unread($emp));
        $this->postJson("/api/v1/me/requests/{$req}/replies", ['body' => 'Still not charging with the new cable.'], $emp)->assertCreated();
        $this->assertSame('open', $this->getJson("/api/v1/tickets/{$req}", $agent)->json('data.status'));
        $this->assertContains('Rafi Islam replied on TKT-00001', $this->unread($agent));

        // A closed request takes no more replies.
        $this->putJson("/api/v1/tickets/{$req}", ['status' => 'closed'], $agent)->assertOk();
        $this->postJson("/api/v1/me/requests/{$req}/replies", ['body' => 'Hello?'], $emp)->assertStatus(422);
    }

    public function test_switching_the_support_app_off_closes_the_desk_and_staff_requests(): void
    {
        [$emp] = $this->staff('rafi@example.com', 'employee', 'Rafi Islam');
        $this->postJson('/api/v1/tickets', ['subject' => 'Hello'], $this->h)->assertCreated();

        $apps = collect($this->getJson('/api/v1/apps', $this->h)->json('data.apps'))->where('enabled', true)->pluck('key')->reject(fn ($k) => $k === 'support')->values()->all();
        $this->putJson('/api/v1/apps', ['apps' => $apps], $this->h)->assertOk();

        $this->getJson('/api/v1/tickets', $this->h)->assertForbidden();
        $this->getJson('/api/v1/support/summary', $this->h)->assertForbidden();
        $this->getJson('/api/v1/me/requests', $emp)->assertForbidden();
        $this->postJson('/api/v1/me/requests', ['subject' => 'Help'], $emp)->assertForbidden();
        $this->assertEmpty(collect($this->getJson('/api/v1/search?q=hello', $this->h)->json('data'))->where('type', 'Ticket'));
    }
}
