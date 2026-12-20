<?php

namespace Tests\Feature;

use App\Models\Role;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

/** Projects and tasks, notices, calendar, documents, assets, shifts and "my work". */
class OfficeTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    private array $h;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        Storage::fake('local');
        $this->h = $this->ownerWithBusiness();
        $tenantHeaders = array_diff_key($this->h, ['X-Business-ID' => 1]);
        $this->putJson('/api/v1/businesses/' . $this->h['X-Business-ID'], ['business_types' => ['retail', 'corporate']], $tenantHeaders)->assertOk();
    }

    /** A staff member with a system role and an employee record. Returns [headers, userId, employeeId]. */
    private function staff(string $email, string $role, string $name, array $employee = []): array
    {
        $roleId = Role::where('slug', $role)->where('is_system', true)->value('id');
        $userId = $this->postJson('/api/v1/users', ['name' => $name, 'email' => $email, 'password' => 'staff-pass-123', 'role_id' => $roleId], $this->h)->assertCreated()->json('data.id');
        $token = $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'staff-pass-123'])->assertOk()->json('data.token');
        $emp = $this->postJson('/api/v1/employees', $employee + [
            'name' => $name, 'employee_code' => strtoupper(substr($email, 0, 3)), 'join_date' => '2026-01-01', 'basic_salary' => 20000, 'user_id' => $userId,
        ], $this->h)->assertCreated()->json('data.id');

        return [['Authorization' => "Bearer {$token}"] + array_intersect_key($this->h, array_flip(['X-Tenant-ID', 'X-Business-ID'])), (int) $userId, (int) $emp];
    }

    private function unread(array $h): array
    {
        return collect($this->getJson('/api/v1/notifications', $h)->assertOk()->json('data'))->where('read_at', null)->pluck('title')->all();
    }

    public function test_projects_and_tasks_with_board_checklist_comments_time_and_files(): void
    {
        $h = $this->h;
        [$pm, $pmId] = $this->staff('pm@example.com', 'project_manager', 'Nadia Rahman');
        [$dev, $devId] = $this->staff('dev@example.com', 'employee', 'Tanvir Ahmed');
        [$other] = $this->staff('oth@example.com', 'employee', 'Someone Else');

        $project = $this->postJson('/api/v1/projects', [
            'name' => 'New website', 'code' => 'WEB', 'due_date' => now()->addMonth()->toDateString(), 'budget' => 150000, 'member_ids' => [$devId],
        ], $pm)->assertCreated()->assertJsonPath('data.manager_id', $pmId)->json('data.id');

        // Only people on the project see it; the owner sees everything.
        $this->assertCount(1, $this->getJson('/api/v1/projects', $dev)->assertOk()->json('data'));
        $this->assertCount(0, $this->getJson('/api/v1/projects', $other)->assertOk()->json('data'));
        $this->assertCount(1, $this->getJson('/api/v1/projects', $h)->json('data'));
        $this->getJson("/api/v1/projects/{$project}", $other)->assertNotFound();

        // A task given to the developer tells them.
        $task = $this->postJson('/api/v1/tasks', [
            'project_id' => $project, 'title' => 'Design home page', 'assignee_id' => $devId, 'priority' => 'high',
            'due_date' => now()->subDay()->toDateString(), 'checklist' => ['Wireframe', 'Colours', 'Review'],
        ], $pm)->assertCreated()->assertJsonPath('data.checklist_count', 3)->assertJsonPath('data.is_late', true)->json('data.id');
        $this->assertContains('New task: Design home page', $this->unread($dev));
        $this->assertSame([$task], array_column($this->getJson('/api/v1/tasks?made=1', $pm)->assertOk()->json('data'), 'id'));
        $this->assertCount(0, $this->getJson('/api/v1/tasks?made=1', $dev)->assertOk()->json('data'));

        // Someone outside the project can neither see nor add tasks to it.
        $this->getJson("/api/v1/tasks/{$task}", $other)->assertNotFound();
        $this->postJson('/api/v1/tasks', ['project_id' => $project, 'title' => 'Sneaky'], $other)->assertStatus(422)->assertJsonValidationErrors('project_id');

        // The developer works on it: ticks the list, logs time, comments, attaches a file.
        $items = $this->getJson("/api/v1/tasks/{$task}", $dev)->assertOk()->json('data.checklist');
        $this->putJson("/api/v1/tasks/{$task}/checklist/{$items[0]['id']}", ['done' => true], $dev)->assertOk();
        $this->postJson("/api/v1/tasks/{$task}/time", ['date' => now()->toDateString(), 'minutes' => 90, 'note' => 'First draft'], $dev)->assertCreated();
        $this->postJson("/api/v1/tasks/{$task}/time", ['date' => now()->addDay()->toDateString(), 'minutes' => 30], $dev)->assertStatus(422);
        $this->postJson("/api/v1/tasks/{$task}/comments", ['body' => 'Draft is in the file.'], $dev)->assertCreated();
        $this->assertContains('Tanvir Ahmed commented on Design home page', $this->unread($pm));

        $file = $this->postJson("/api/v1/tasks/{$task}/attachments", ['file' => UploadedFile::fake()->create('home.pdf', 120, 'application/pdf')], $dev)
            ->assertCreated()->assertJsonMissingPath('data.path')->json('data.id');
        $this->get("/api/v1/documents/{$file}/download", $pm)->assertOk()->assertHeader('content-disposition');
        $this->get("/api/v1/documents/{$file}/download", $other)->assertForbidden();
        $this->postJson("/api/v1/tasks/{$task}/attachments", ['file' => UploadedFile::fake()->create('evil.php', 1, 'text/x-php')], $dev)->assertStatus(422);

        $board = collect($this->getJson("/api/v1/tasks?board=1&project_id={$project}", $dev)->assertOk()->json('data'));
        $row = $board->firstWhere('id', $task);
        $this->assertSame(1, $row['checklist_done_count']);
        $this->assertSame(90, $row['minutes_logged']);
        $this->assertSame(1, $row['comments_count']);
        $this->assertSame(1, $row['attachments_count']);

        // Drag to done: the person who made it hears about it; the project shows progress.
        $second = $this->postJson('/api/v1/tasks', ['project_id' => $project, 'title' => 'Write copy'], $pm)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/tasks/{$task}/move", ['status' => 'done', 'position' => 0], $dev)->assertOk()->assertJsonPath('data.status', 'done');
        $this->assertContains('Task done: Design home page', $this->unread($pm));
        $this->assertNotNull($this->getJson("/api/v1/tasks/{$task}", $dev)->json('data.completed_at'));
        $p = $this->getJson("/api/v1/projects/{$project}", $pm)->assertOk();
        $this->assertSame(50, $p->json('data.progress'));
        $this->assertSame(90, $p->json('data.minutes_logged'));
        $this->assertSame(1, $this->getJson("/api/v1/projects/{$project}/summary", $pm)->json('data.by_status.done'));

        // Timesheet: staff see their own hours, the owner sees everyone's.
        $range = 'from=' . now()->subWeek()->toDateString() . '&to=' . now()->toDateString();
        $this->assertSame(90, $this->getJson("/api/v1/tasks/timesheet?{$range}", $dev)->assertOk()->json('data.total'));
        $this->assertSame(0, $this->getJson("/api/v1/tasks/timesheet?{$range}", $other)->json('data.total'));

        // A project with open tasks cannot be deleted.
        $this->deleteJson("/api/v1/projects/{$project}", [], $h)->assertStatus(422);
        $this->deleteJson("/api/v1/tasks/{$second}", [], $pm)->assertOk();
        $this->deleteJson("/api/v1/projects/{$project}", [], $h)->assertOk();

        // My work lists what is mine.
        $mine = $this->postJson('/api/v1/tasks', ['title' => 'Send invoices', 'assignee_id' => $devId, 'due_date' => now()->toDateString()], $h)->assertCreated();
        $me = $this->getJson('/api/v1/me/overview', $dev)->assertOk();
        $this->assertSame('Tanvir Ahmed', $me->json('data.employee.name'));
        $this->assertSame(1, $me->json('data.task_counts.due_today'));
        $this->assertSame($mine->json('data.id'), $me->json('data.tasks.0.id'));
    }

    public function test_notices_reach_their_audience_and_track_reads(): void
    {
        $h = $this->h;
        $sales = $this->postJson('/api/v1/departments', ['name' => 'Sales'], $h)->assertCreated()->json('data.id');
        $accounts = $this->postJson('/api/v1/departments', ['name' => 'Accounts'], $h)->assertCreated()->json('data.id');
        [$seller] = $this->staff('sel@example.com', 'employee', 'Rafi Seller', ['department_id' => $sales]);
        [$clerk] = $this->staff('clk@example.com', 'employee', 'Mitu Clerk', ['department_id' => $accounts]);

        $all = $this->postJson('/api/v1/notices', ['title' => 'Office closed on Friday', 'body' => 'Victory Day.', 'pinned' => true], $h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/notices', ['title' => 'Sales target', 'body' => 'Push the Eid offer.', 'audience' => 'department', 'department_id' => $sales], $h)->assertCreated();
        $this->postJson('/api/v1/notices', ['title' => 'Old news', 'body' => 'Gone.', 'expires_at' => now()->subDay()->toDateString()], $h)->assertCreated();
        $this->postJson('/api/v1/notices', ['title' => 'Bad', 'body' => 'x', 'audience' => 'department'], $h)->assertStatus(422);

        $this->assertEqualsCanonicalizing(['Office closed on Friday', 'Sales target'], collect($this->getJson('/api/v1/notices', $seller)->assertOk()->json('data'))->pluck('title')->all());
        $this->assertSame(['Office closed on Friday'], collect($this->getJson('/api/v1/notices', $clerk)->json('data'))->pluck('title')->all());
        $this->assertContains('Notice: Sales target', $this->unread($seller));
        $this->assertNotContains('Notice: Sales target', $this->unread($clerk));
        $this->postJson('/api/v1/notices', ['title' => 'Mine', 'body' => 'x'], $seller)->assertForbidden();

        $this->assertSame(2, $this->getJson('/api/v1/notices/unread-count', $seller)->json('data.count'));
        $this->getJson("/api/v1/notices/{$all}", $seller)->assertOk()->assertJsonPath('data.read_by_me', true);
        $this->assertSame(1, $this->getJson('/api/v1/notices/unread-count', $seller)->json('data.count'));

        $reads = $this->getJson("/api/v1/notices/{$all}/reads", $h)->assertOk();
        $this->assertSame('Rafi', $reads->json('data.read.0.user.first_name'));
        $this->assertSame(['Mitu Clerk'], collect($reads->json('data.not_read'))->pluck('name')->all());
        $this->getJson("/api/v1/notices/{$all}/reads", $seller)->assertForbidden();
    }

    public function test_calendar_shows_meetings_holidays_leave_and_deadlines(): void
    {
        $h = $this->h;
        [$staff, $staffId, $emp] = $this->staff('cal@example.com', 'employee', 'Sumi Akter');
        $day = now()->addDays(3)->toDateString();

        $event = $this->postJson('/api/v1/events', [
            'title' => 'Weekly planning', 'kind' => 'meeting', 'starts_at' => "{$day} 10:00", 'ends_at' => "{$day} 11:00",
            'location' => 'Board room', 'attendee_ids' => [$staffId],
        ], $h)->assertCreated()->json('data.id');
        $this->assertContains('Invitation: Weekly planning', $this->unread($staff));
        $this->postJson('/api/v1/events', ['title' => 'Bad', 'starts_at' => "{$day} 10:00", 'ends_at' => "{$day} 09:00"], $h)->assertStatus(422);

        $this->postJson('/api/v1/holidays', ['name' => 'Victory Day', 'date' => now()->addDays(4)->toDateString()], $h)->assertCreated();
        $this->postJson('/api/v1/holidays', ['name' => 'Again', 'date' => now()->addDays(4)->toDateString()], $h)->assertStatus(422);
        $this->postJson('/api/v1/holidays', ['name' => 'Mine', 'date' => now()->addDays(5)->toDateString()], $staff)->assertForbidden();

        $leave = $this->postJson('/api/v1/leave-requests', ['employee_id' => $emp, 'type' => 'annual', 'start_date' => now()->startOfWeek()->addDays(8)->toDateString(), 'end_date' => now()->startOfWeek()->addDays(9)->toDateString()], $staff)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/leave-requests/{$leave}/approve", [], $h)->assertOk();
        $this->postJson('/api/v1/tasks', ['title' => 'File VAT return', 'assignee_id' => $staffId, 'due_date' => now()->addDays(2)->toDateString()], $h)->assertCreated();

        $range = 'from=' . now()->toDateString() . '&to=' . now()->addDays(10)->toDateString();
        $feed = collect($this->getJson("/api/v1/calendar?{$range}", $staff)->assertOk()->json('data'));
        $this->assertEqualsCanonicalizing(['event', 'holiday', 'leave', 'task'], $feed->pluck('type')->unique()->values()->all());
        $this->assertSame('pending', $feed->firstWhere('type', 'event')['my_response']);

        $this->postJson("/api/v1/events/{$event}/respond", ['response' => 'yes'], $staff)->assertOk();
        $this->assertSame('yes', collect($this->getJson("/api/v1/calendar?{$range}", $staff)->json('data'))->firstWhere('type', 'event')['my_response']);
        $this->putJson("/api/v1/events/{$event}", ['title' => 'Hijacked'], $staff)->assertForbidden();
        $this->postJson("/api/v1/events/{$event}/respond", ['response' => 'yes'], $h)->assertStatus(422);
    }

    public function test_documents_folders_limited_by_role(): void
    {
        $h = $this->h;
        [$hr] = $this->staff('hr@example.com', 'hr_manager', 'Hasan HR');
        [$staff] = $this->staff('emp@example.com', 'employee', 'Plain Staff');

        $policies = $this->postJson('/api/v1/document-folders', ['name' => 'Policies'], $h)->assertCreated()->json('data.id');
        $contracts = $this->postJson('/api/v1/document-folders', ['name' => 'Contracts', 'roles' => ['hr_manager']], $h)->assertCreated()->json('data.id');

        $this->postJson('/api/v1/documents', ['folder_id' => $policies, 'file' => UploadedFile::fake()->create('leave-policy.pdf', 50, 'application/pdf')], $hr)->assertCreated();
        $secret = $this->postJson('/api/v1/documents', ['folder_id' => $contracts, 'file' => UploadedFile::fake()->create('contract.docx', 50)], $hr)->assertCreated()->json('data.id');

        $this->assertSame(['Policies'], collect($this->getJson('/api/v1/document-folders', $staff)->assertOk()->json('data'))->pluck('name')->all());
        $this->assertCount(2, $this->getJson('/api/v1/document-folders', $hr)->json('data'));
        $this->assertSame(['leave-policy.pdf'], collect($this->getJson('/api/v1/documents', $staff)->assertOk()->json('data'))->pluck('name')->all());
        $this->getJson("/api/v1/documents?folder_id={$contracts}", $staff)->assertForbidden();
        $this->get("/api/v1/documents/{$secret}/download", $staff)->assertForbidden();
        $this->get("/api/v1/documents/{$secret}/download", $hr)->assertOk();
        $this->postJson('/api/v1/documents', ['folder_id' => $policies, 'file' => UploadedFile::fake()->create('x.pdf', 5)], $staff)->assertForbidden();

        $this->deleteJson("/api/v1/document-folders/{$contracts}", [], $h)->assertStatus(422);
        $this->deleteJson("/api/v1/documents/{$secret}", [], $staff)->assertForbidden();
        $this->deleteJson("/api/v1/documents/{$secret}", [], $hr)->assertOk();
        $this->deleteJson("/api/v1/document-folders/{$contracts}", [], $h)->assertOk();
    }

    public function test_assets_assignment_repairs_depreciation_and_retiring_keep_the_books_balanced(): void
    {
        $h = $this->h;
        [$staff, , $emp] = $this->staff('ast@example.com', 'employee', 'Laptop User');

        $laptop = $this->postJson('/api/v1/assets', [
            'name' => 'Dell Latitude 5440', 'category' => 'Computers', 'serial_number' => 'DL-5440-01',
            'purchase_date' => now()->subMonths(2)->toDateString(), 'cost' => 96000, 'salvage_value' => 6000, 'useful_life_months' => 36, 'paid_from' => 'bank',
        ], $h)->assertCreated()->assertJsonPath('data.tag', 'AST-0001')->assertJsonPath('data.monthly_depreciation', 2500)->json('data.id');
        $desk = $this->postJson('/api/v1/assets', ['name' => 'Old desk', 'purchase_date' => now()->subYear()->toDateString(), 'cost' => 8000, 'paid_from' => 'opening'], $h)->assertCreated()->json('data.id');
        // Before any depreciation the end value can still change; it never goes above the cost.
        $this->putJson("/api/v1/assets/{$desk}", ['salvage_value' => 500], $h)->assertOk()->assertJsonPath('data.salvage_value', '500.00');
        $this->putJson("/api/v1/assets/{$desk}", ['salvage_value' => 9000], $h)->assertOk()->assertJsonPath('data.salvage_value', '8000.00');
        $this->putJson("/api/v1/assets/{$desk}", ['salvage_value' => 0], $h)->assertOk();

        $bs = $this->getJson('/api/v1/reports/trial-balance', $h)->assertOk();
        $this->assertEquals($bs->json('data.total_debit'), $bs->json('data.total_credit'));

        // Hand it over and take it back.
        $this->postJson("/api/v1/assets/{$laptop}/assign", ['employee_id' => $emp, 'date' => now()->toDateString(), 'condition' => 'New'], $h)->assertOk()->assertJsonPath('data.status', 'assigned');
        $this->postJson("/api/v1/assets/{$laptop}/assign", ['employee_id' => $emp, 'date' => now()->toDateString()], $h)->assertStatus(422);
        $this->assertSame('Dell Latitude 5440', $this->getJson('/api/v1/me/overview', $staff)->json('data.assets.0.name'));
        $this->postJson("/api/v1/assets/{$laptop}/retire", ['date' => now()->toDateString()], $h)->assertStatus(422);
        $this->postJson("/api/v1/assets/{$laptop}/return", ['date' => now()->toDateString(), 'condition' => 'Screen cracked', 'status' => 'repair'], $h)->assertOk()->assertJsonPath('data.status', 'repair');

        $this->postJson("/api/v1/assets/{$laptop}/maintenance", ['date' => now()->toDateString(), 'description' => 'New screen', 'vendor' => 'Fix-It', 'cost' => 4500, 'paid_from' => 'cash', 'back_in_store' => true], $h)
            ->assertOk()->assertJsonPath('data.status', 'in_store')->assertJsonPath('data.maintenance.0.cost', '4500.00');

        // Monthly depreciation: once per month, never for a future month.
        $period = now()->format('Y-m');
        $preview = $this->getJson("/api/v1/assets/depreciation/preview?period={$period}", $h)->assertOk();
        $this->assertEquals(2500, $preview->json('data.lines.0.amount'));
        $this->postJson('/api/v1/assets/depreciation', ['period' => now()->addMonth()->format('Y-m')], $h)->assertStatus(422);
        $this->postJson('/api/v1/assets/depreciation', ['period' => $period], $staff)->assertForbidden();
        $run = $this->postJson('/api/v1/assets/depreciation', ['period' => $period], $h)->assertCreated();
        $this->assertSame(2, $run->json('data.assets_count'));
        $this->postJson('/api/v1/assets/depreciation', ['period' => $period], $h)->assertStatus(422);
        $this->assertEquals(93500, $this->getJson("/api/v1/assets/{$laptop}", $h)->json('data.book_value'));
        $this->putJson("/api/v1/assets/{$laptop}", ['useful_life_months' => 12, 'location' => 'Desk 4'], $h)->assertOk()->assertJsonPath('data.useful_life_months', 36);

        $stats = $this->getJson('/api/v1/assets/stats', $h)->assertOk();
        $this->assertSame(2, $stats->json('data.count'));
        $this->assertSame(['Computers'], $stats->json('data.categories'));

        // Retire: the rest of its value is written off. Books still balance.
        $this->deleteJson("/api/v1/assets/{$laptop}", [], $h)->assertStatus(422);
        $this->postJson("/api/v1/assets/{$laptop}/retire", ['date' => now()->toDateString()], $h)->assertOk()->assertJsonPath('data.status', 'retired');
        $tb = $this->getJson('/api/v1/reports/trial-balance', $h)->assertOk();
        $this->assertEquals($tb->json('data.total_debit'), $tb->json('data.total_credit'));
        $this->assertSame(1, $this->getJson('/api/v1/assets/stats', $h)->json('data.count'));
    }

    public function test_shift_roster_and_app_switch(): void
    {
        $h = $this->h;
        [$staff, , $emp] = $this->staff('shf@example.com', 'employee', 'Shift Worker');
        $morning = $this->postJson('/api/v1/shifts', ['name' => 'Morning', 'start_time' => '08:00', 'end_time' => '16:00', 'break_minutes' => 30], $h)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/shifts', ['name' => 'Bad', 'start_time' => '25:00', 'end_time' => '16:00'], $h)->assertStatus(422);

        $monday = now()->startOfWeek()->toDateString();
        $this->putJson('/api/v1/roster', ['cells' => [
            ['employee_id' => $emp, 'date' => $monday, 'shift_id' => $morning],
            ['employee_id' => $emp, 'date' => now()->startOfWeek()->addDay()->toDateString(), 'shift_id' => $morning],
        ]], $h)->assertOk();
        $this->putJson('/api/v1/roster', ['cells' => [['employee_id' => $emp, 'date' => $monday, 'shift_id' => $morning]]], $staff)->assertForbidden();

        $this->postJson('/api/v1/holidays', ['name' => 'Holiday', 'date' => now()->startOfWeek()->addDays(8)->toDateString()], $h)->assertCreated();
        $this->postJson('/api/v1/roster/copy-week', ['from' => $monday], $h)->assertOk()->assertJsonPath('message', 'Copied 1 shifts to the next week.');

        $roster = $this->getJson('/api/v1/roster?from=' . $monday . '&to=' . now()->startOfWeek()->addDays(13)->toDateString(), $h)->assertOk();
        $this->assertCount(14, $roster->json('data.days'));
        $this->assertCount(3, $roster->json('data.assignments'));
        $this->deleteJson("/api/v1/shifts/{$morning}", [], $h)->assertStatus(422);

        // Switching the Projects app off withdraws it.
        $apps = collect($this->getJson('/api/v1/apps', $h)->json('data.apps'))->where('enabled', true)->pluck('key')->reject(fn ($k) => $k === 'projects')->values()->all();
        $this->putJson('/api/v1/apps', ['apps' => $apps], $h)->assertOk();
        $this->getJson('/api/v1/tasks', $h)->assertForbidden();
        $this->getJson('/api/v1/notices', $h)->assertOk();
    }
}
