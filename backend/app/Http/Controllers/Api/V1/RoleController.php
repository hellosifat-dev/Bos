<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Role\StoreRoleRequest;
use App\Http\Requests\Role\UpdateRoleRequest;
use App\Http\Resources\RoleResource;
use App\Models\Permission;
use App\Models\Role;
use App\Services\AuditService;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;

class RoleController extends Controller
{
    public function __construct(private AuditService $auditService) {}

    public function index(Request $request): JsonResponse
    {
        $tenantId   = $request->header('X-Tenant-ID');
        $businessId = $request->header('X-Business-ID');

        $roles = Role::where(function ($q) use ($tenantId, $businessId) {
                $q->where('is_system', true)
                  ->orWhere(fn($q2) => $q2->where('tenant_id', $tenantId)->where('business_id', $businessId));
            })
            ->when(!$request->user()->is_super_admin, fn ($q) => $q->where('slug', '!=', 'super_admin'))
            ->withCount(['userRoles as users_count' => fn ($q) => $q->where('business_id', $businessId)])
            ->with('permissions')
            ->when($request->search, fn($q) => $q->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($request->search) . '%']))
            ->orderBy('is_system', 'desc')
            ->orderBy('name')
            ->paginate(BusinessScope::perPage($request->per_page, 100));

        return response()->json([
            'success' => true,
            'data'    => RoleResource::collection($roles),
            'meta'    => ['current_page' => $roles->currentPage(), 'last_page' => $roles->lastPage(), 'total' => $roles->total()],
        ]);
    }

    public function store(StoreRoleRequest $request): JsonResponse
    {
        $data                = $request->validated();
        $permissionIds       = Arr::pull($data, 'permission_ids', []) ?? [];
        BusinessScope::assertGrantable($request->user(), $permissionIds);
        $business            = $request->attributes->get('business');
        $data['tenant_id']   = $business->tenant_id;
        $business_id         = $business->id;
        $data['business_id'] = $business_id;
        $data['is_system']   = false;
        $data['level']       = 'custom';
        $data['scope']       = $data['scope'] ?? 'business';
        $data['slug']        = $this->uniqueSlug($data['slug'] ?? $data['name'], $business_id);

        $role = Role::create($data);
        $role->permissions()->sync($permissionIds);

        $this->auditService->record('create', 'roles', $role->id, null, $data + ['permission_ids' => $permissionIds]);

        return response()->json([
            'success' => true,
            'data'    => new RoleResource($role->load('permissions')),
            'message' => 'Role created successfully.',
        ], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $tenantId   = $request->header('X-Tenant-ID');
        $businessId = $request->header('X-Business-ID');

        $role = Role::where(function ($q) use ($tenantId, $businessId) {
                $q->where('is_system', true)
                  ->orWhere(fn($q2) => $q2->where('tenant_id', $tenantId)->where('business_id', $businessId));
            })
            ->with('permissions')
            ->findOrFail($id);

        return response()->json(['success' => true, 'data' => new RoleResource($role)]);
    }

    public function update(UpdateRoleRequest $request, string $id): JsonResponse
    {
        $role = $this->customRole($request, $id);
        if ($request->has('permission_ids')) {
            BusinessScope::assertGrantable($request->user(), $request->permission_ids ?? []);
        }

        $old = $role->toArray();
        $role->update($request->safe()->except('permission_ids', 'slug'));

        if ($request->has('permission_ids')) {
            $role->permissions()->sync($request->permission_ids ?? []);
        }

        $this->auditService->record('update', 'roles', $role->id, $old, $request->validated());

        return response()->json([
            'success' => true,
            'data'    => new RoleResource($role->load('permissions')),
            'message' => 'Role updated successfully.',
        ]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $role = $this->customRole($request, $id);

        if ($role->users()->count() > 0) {
            return response()->json(['success' => false, 'message' => 'Cannot delete role with assigned users.'], 422);
        }

        $this->auditService->record('delete', 'roles', $role->id, $role->toArray(), null);
        $role->delete();

        return response()->json(['success' => true, 'message' => 'Role deleted successfully.']);
    }

    public function syncPermissions(Request $request, string $id): JsonResponse
    {
        $request->validate(['permission_ids' => 'required|array', 'permission_ids.*' => 'exists:permissions,id']);

        $role = $this->customRole($request, $id);
        BusinessScope::assertGrantable($request->user(), $request->permission_ids);

        $role->permissions()->sync($request->permission_ids);
        $this->auditService->record('sync_permissions', 'roles', $role->id, null, ['permission_ids' => $request->permission_ids]);

        return response()->json([
            'success' => true,
            'data'    => new RoleResource($role->load('permissions')),
            'message' => 'Permissions synced successfully.',
        ]);
    }

    private function customRole(Request $request, string $id): Role
    {
        return Role::where('tenant_id', $request->attributes->get('business')->tenant_id)
            ->where('business_id', $request->attributes->get('business')->id)
            ->where('is_system', false)
            ->findOrFail($id);
    }

    private function uniqueSlug(string $source, int $businessId): string
    {
        $base = Str::slug($source, '_') ?: 'role';
        $slug = $base;
        $i = 2;
        while (Role::where('business_id', $businessId)->where('slug', $slug)->exists()) {
            $slug = "{$base}_{$i}";
            $i++;
        }
        return $slug;
    }
}
