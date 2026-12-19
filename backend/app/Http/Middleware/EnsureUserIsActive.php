<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Tokens issued before an account was suspended or deactivated stop working
 * on the next request, not only at the next login.
 */
class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next)
    {
        $user = $request->user();

        if ($user && in_array($user->status, ['suspended', 'inactive'], true)) {
            $token = $user->currentAccessToken();
            if ($token instanceof \Laravel\Sanctum\PersonalAccessToken) {
                $token->delete();
            }

            return response()->json([
                'success' => false,
                'message' => "Your account is {$user->status}. Please contact your administrator.",
                'data'    => null,
            ], 401);
        }

        return $next($request);
    }
}
