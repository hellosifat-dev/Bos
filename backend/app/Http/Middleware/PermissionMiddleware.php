<?php

namespace App\Http\Middleware;

use App\Services\AppRegistry;
use App\Services\PermissionService;
use Closure;
use Illuminate\Http\Request;

/**
 * Usage: ->middleware('permission:view,branches')  (action, module)
 */
class PermissionMiddleware
{
    public function __construct(private PermissionService $permissions, private AppRegistry $apps) {}

    public function handle(Request $request, Closure $next, string $action, string $module)
    {
        $user       = $request->user();
        $businessId = $request->attributes->get('business')?->id ?? $request->header('X-Business-ID');

        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Unauthenticated.'], 401);
        }

        // A switched-off app withdraws its permissions for everyone, the owner included.
        $business = $request->attributes->get('business');
        if ($business && !$this->apps->moduleEnabled($business, $module)) {
            $app = $this->apps->apps()[$this->apps->appForModule($module)]['label'] ?? $module;
            return response()->json([
                'success' => false,
                'message' => "The {$app} app is switched off for this business. The owner can switch it on in Settings, Apps.",
            ], 403);
        }

        if (!$businessId || !$this->permissions->userCan($user, "{$module}.{$action}", (int) $businessId)) {
            return response()->json([
                'success' => false,
                'message' => "You do not have permission to {$action} {$module}.",
            ], 403);
        }

        return $next($request);
    }
}
