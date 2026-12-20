<?php

namespace App\Support;

use App\Models\Business;
use App\Models\Permission;
use App\Models\User;
use App\Models\UserRole;
use App\Services\PermissionService;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Exists;
use Illuminate\Validation\ValidationException;

/**
 * Validation rules and checks that keep references inside the business the
 * request is working in. Plain `exists:table,id` rules accept rows from any
 * tenant, so every foreign key a client can send goes through one of these.
 */
class BusinessScope
{
    public static function business(): Business
    {
        return app('current_business');
    }

    /** System roles (except super_admin) and this business's own custom roles. */
    public static function assignableRole(): Exists
    {
        $business = self::business();

        return Rule::exists('roles', 'id')
            ->where(function ($q) use ($business) {
                $q->where(fn ($s) => $s->where('is_system', true)->where('slug', '!=', 'super_admin'))
                  ->orWhere(fn ($c) => $c->where('is_system', false)
                      ->where('tenant_id', $business->tenant_id)
                      ->where('business_id', $business->id));
            });
    }

    public static function branch(): Exists
    {
        return Rule::exists('branches', 'id')->where('business_id', self::business()->id)->whereNull('deleted_at');
    }

    public static function department(): Exists
    {
        return Rule::exists('departments', 'id')->where('business_id', self::business()->id);
    }

    /** A user who belongs to this business: its owner or anyone holding a role in it. */
    public static function member(): \Closure
    {
        $business = self::business();

        return function (string $attribute, $value, \Closure $fail) use ($business) {
            if ($value === null) {
                return;
            }
            $ok = (int) $value === (int) $business->owner_id
                || UserRole::where('business_id', $business->id)->where('user_id', $value)->exists();
            if (!$ok) {
                $fail('The selected user is not a member of this business.');
            }
        };
    }

    /**
     * Nobody can hand out a permission they do not hold themselves, so a user
     * with roles.edit cannot build a role that is stronger than their own.
     */
    public static function assertGrantable(User $actor, array $permissionIds): void
    {
        if (!$permissionIds) {
            return;
        }

        $held = app(PermissionService::class)->getUserPermissions($actor, self::business()->id);
        // Permissions of switched-off apps give nothing in this business, so they are not compared.
        $requested = app(\App\Services\AppRegistry::class)->filterPermissions(self::business(), Permission::whereIn('id', $permissionIds)->pluck('slug'));
        $missing = $requested->diff($held)->values();

        if ($missing->isNotEmpty()) {
            throw ValidationException::withMessages([
                'permission_ids' => ['You cannot grant permissions you do not have: ' . $missing->take(5)->implode(', ')
                    . ($missing->count() > 5 ? ' …' : '') . '.'],
            ]);
        }
    }

    /** Same rule for roles: a role may only be given out by someone who holds all of it. */
    public static function assertRoleGrantable(User $actor, ?int $roleId): void
    {
        if (!$roleId) {
            return;
        }
        $ids = \App\Models\Role::find($roleId)?->permissions()->pluck('permissions.id')->all() ?? [];
        try {
            self::assertGrantable($actor, $ids);
        } catch (ValidationException) {
            throw ValidationException::withMessages(['role_id' => ['You cannot assign a role with more access than your own.']]);
        }
    }

    public static function isOwner(User $user, ?Business $business = null): bool
    {
        $business ??= self::business();

        return $user->is_super_admin || app(PermissionService::class)->isBusinessOwner($user, $business->id);
    }

    public static function can(User $user, string $permission): bool
    {
        return app(PermissionService::class)->userCan($user, $permission, self::business()->id);
    }

    /** Page size from the request, capped so one call cannot load a whole table. */
    public static function perPage($value, int $default = 15, int $max = 100): int
    {
        return max(1, min((int) ($value ?: $default), $max));
    }
}
