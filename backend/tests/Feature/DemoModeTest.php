<?php

namespace Tests\Feature;

use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesBusiness;
use Tests\TestCase;

class DemoModeTest extends TestCase
{
    use RefreshDatabase, CreatesBusiness;

    public function test_demo_info_is_hidden_unless_demo_mode_is_on(): void
    {
        $this->getJson('/api/v1/demo')->assertOk()->assertExactJson(['success' => true, 'data' => ['enabled' => false]]);

        config(['bos.demo.enabled' => true, 'bos.demo.email' => 'demo@example.com', 'bos.demo.password' => 'try-it']);
        $this->getJson('/api/v1/demo')->assertOk()
            ->assertJsonPath('data.enabled', true)
            ->assertJsonPath('data.email', 'demo@example.com');
    }

    public function test_the_shared_account_cannot_be_locked_or_removed(): void
    {
        $this->seed(DatabaseSeeder::class);
        $h = $this->ownerWithBusiness('demo@example.com');
        config(['bos.demo.enabled' => true, 'bos.demo.email' => 'demo@example.com']);

        $me = $this->getJson('/api/v1/auth/me', $h)->assertOk()->json('data.id');

        $this->postJson('/api/v1/auth/2fa/enable', ['password' => 'secret-pass-1'], $h)->assertForbidden()->assertJsonPath('demo', true);
        $this->putJson("/api/v1/users/{$me}", ['password' => 'locked-out-123'], $h)->assertForbidden();
        $this->deleteJson('/api/v1/businesses/' . $h['X-Business-ID'], [], $h)->assertForbidden();
        $this->postJson('/api/v1/auth/register', ['name' => 'X', 'email' => 'x@example.com', 'password' => 'abcdefgh1', 'password_confirmation' => 'abcdefgh1'])
            ->assertForbidden();

        // Normal work still goes through.
        $this->postJson('/api/v1/categories', ['name' => 'Snacks'], $h)->assertCreated();
        $this->getJson('/api/v1/dashboard/stats', $h)->assertOk();

        // Logging in as the demo account is not throttled like a normal account.
        for ($i = 0; $i < 7; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => 'demo@example.com', 'password' => 'secret-pass-1'], ['REMOTE_ADDR' => "10.0.0.{$i}"])->assertOk();
        }
    }

    public function test_demo_reset_refuses_to_run_outside_demo_mode(): void
    {
        $this->artisan('bos:demo')->assertFailed();
    }
}
