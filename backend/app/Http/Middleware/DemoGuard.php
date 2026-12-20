<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Public demo only (BOS_DEMO=true): everyone shares one sign-in, so block the
 * few actions that would lock other visitors out or remove the demo itself.
 * Everything else (sales, stock, HR, accounting, roles) stays fully usable;
 * the data is reset every night.
 */
class DemoGuard
{
    public function handle(Request $request, Closure $next): Response
    {
        if (!config('bos.demo.enabled') || $request->isMethodSafe()) {
            return $next($request);
        }

        if ($request->is('api/v1/auth/register')) {
            return $this->deny('Sign-up is off in the demo. Use the demo account on the sign-in page.');
        }

        if ($request->is('api/v1/auth/forgot-password', 'api/v1/auth/reset-password')) {
            return $this->deny('Password reset is off in the demo.');
        }

        $user = auth('sanctum')->user();
        if (!$user || strtolower($user->email) !== strtolower((string) config('bos.demo.email'))) {
            return $next($request);
        }

        $blocked = $request->is('api/v1/auth/2fa/enable', 'api/v1/auth/2fa/disable', 'api/v1/auth/sessions/*')
            || ($request->isMethod('DELETE') && $request->is('api/v1/businesses/*'))
            || ($request->is('api/v1/users/' . $user->id, 'api/v1/users/' . $user->id . '/*'));

        return $blocked
            ? $this->deny('This is turned off in the demo so the shared account keeps working for everyone.')
            : $next($request);
    }

    private function deny(string $message): Response
    {
        return response()->json(['success' => false, 'message' => $message, 'demo' => true], 403);
    }
}
