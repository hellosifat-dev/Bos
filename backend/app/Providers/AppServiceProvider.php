<?php

namespace App\Providers;

use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Facades\URL;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Password-reset links point at the SPA.
        ResetPassword::createUrlUsing(fn ($user, string $token) =>
            rtrim(config('app.frontend_url'), '/')
            . '/reset-password?token=' . $token . '&email=' . urlencode($user->getEmailForPasswordReset())
        );

        $this->configureRateLimits();

        // Force HTTPS in production
        if (app()->environment('production')) {
            URL::forceScheme('https');
        }
    }

    /**
     * Brute-force protection. Limits are keyed by IP and, where the request
     * names an account, by that account too, so one attacker cannot spread
     * guesses across addresses or lock everyone out from one address.
     */
    private function configureRateLimits(): void
    {
        $account = fn (Request $r) => strtolower((string) ($r->input('email') ?: $r->input('phone') ?: ''));

        RateLimiter::for('auth-login', fn (Request $r) => [
            Limit::perMinute(10)->by('ip:' . $r->ip()),
            // The shared demo account is signed into by many visitors at once.
            config('bos.demo.enabled') && $account($r) === strtolower((string) config('bos.demo.email'))
                ? Limit::perMinute(120)->by('acct:demo')
                : Limit::perMinute(5)->by('acct:' . $account($r)),
        ]);

        RateLimiter::for('auth-register', fn (Request $r) => Limit::perHour(10)->by('ip:' . $r->ip()));

        // Anything that sends mail or an OTP.
        RateLimiter::for('auth-mail', fn (Request $r) => [
            Limit::perMinute(5)->by('ip:' . $r->ip()),
            Limit::perHour(6)->by('acct:' . $account($r)),
        ]);

        // Guessing a 6-digit code: OTP, 2FA challenge, 2FA enable/disable.
        RateLimiter::for('auth-code', fn (Request $r) => [
            Limit::perMinute(10)->by('ip:' . $r->ip()),
            Limit::perMinute(5)->by('acct:' . ($r->user()?->id ?? $account($r))),
        ]);

        RateLimiter::for('api', fn (Request $r) => app()->bound('bos.seeding')
            ? Limit::none()
            : Limit::perMinute(240)->by($r->user()?->id ?: $r->ip()));
    }
}
