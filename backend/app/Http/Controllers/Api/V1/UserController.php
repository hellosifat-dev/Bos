<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\User\StoreUserRequest;
use App\Http\Requests\User\UpdateUserRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Models\UserRole;
use App\Services\AuditService;
use App\Services\PermissionService;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class UserController extends Controller
{
    public function __construct(
        private AuditService $auditService,
        private PermissionService $permissionService
    ) {}

    public function index(Request $request): JsonResponse
    {
        $business = $request->attributes->get('business');

        $users = User::whereHas('tenants', fn ($q) => $q->where('tenant_id', $business->tenant_id))
            ->with(['roles' => fn ($q) => $q->wherePivot('business_id', $business->id)])
            ->when($request->search, fn ($q) => $q->where(function ($q2) use ($request) {
                $term = '%' . strtolower($request->search) . '%';
                $q2->whereRaw('LOWER(first_name) LIKE ?', [$term])
                   ->orWhereRaw('LOWER(last_name) LIKE ?', [$term])
                   ->orWhereRaw('LOWER(email) LIKE ?', [$term]);
            }))
            ->when($request->status, fn ($q) => $q->where('status', $request->status))
            ->orderBy('first_name')
            ->paginate(BusinessScope::perPage($request->per_page));

        return response()->json([
            'success' => true,
            'data'    => UserResource::collection($users),
            'meta'    => [
                'current_page' => $users->currentPage(),
                'last_page'    => $users->lastPage(),
                'per_page'     => $users->perPage(),
                'total'        => $users->total(),
            ],
        ]);
    }

    public function store(StoreUserRequest $request): JsonResponse
    {
        $data     = $request->validated();
        $business = $request->attributes->get('business');
        $tenant   = $business->tenant;

        BusinessScope::assertRoleGrantable($request->user(), $data['role_id'] ?? null);

        $max = (int) $tenant->max_users;
        if ($max !== -1 && $tenant->users()->count() >= $max) {
            return response()->json([
                'success' => false,
                'message' => "Your plan allows a maximum of {$max} users.",
            ], 422);
        }

        $user = DB::transaction(function () use ($data, $business) {
            $user = User::create(Arr::except($data, ['role_id', 'branch_id', 'department_id', 'send_invitation']) + ['status' => 'active']);
            $user->tenants()->attach($business->tenant_id, ['role' => 'member', 'status' => 'active', 'joined_at' => now()]);

            if (!empty($data['role_id'])) {
                UserRole::create([
                    'user_id'     => $user->id,
                    'role_id'     => $data['role_id'],
                    'business_id' => $business->id,
                    'tenant_id'   => $business->tenant_id,
                    'branch_id'   => $data['branch_id'] ?? null,
                ]);
            }

            return $user;
        });

        $this->auditService->record('create', 'users', $user->id, null, Arr::except($data, ['password']));

        return response()->json([
            'success' => true,
            'data'    => new UserResource($user->load(['roles' => fn ($q) => $q->wherePivot('business_id', $business->id)])),
            'message' => 'User created successfully.',
        ], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $business = $request->attributes->get('business');

        $user = User::whereHas('tenants', fn ($q) => $q->where('tenant_id', $business->tenant_id))
            ->with(['roles' => fn ($q) => $q->wherePivot('business_id', $business->id)])
            ->findOrFail($id);

        return response()->json([
            'success' => true,
            'data'    => new UserResource($user),
        ]);
    }

    public function update(UpdateUserRequest $request, string $id): JsonResponse
    {
        $business = $request->attributes->get('business');
        $actor    = $request->user();
        $user     = $this->findInTenant($business->tenant_id, $id);

        $this->guardOwner($actor, $user, $business);

        $data = $request->validated();
        if (empty($data['password'])) {
            unset($data['password']);
        }

        $self = $user->id === $actor->id;
        if ($self && isset($data['status']) && $data['status'] !== $user->status) {
            throw ValidationException::withMessages(['status' => ['You cannot change the status of your own account.']]);
        }
        if ($self && array_key_exists('role_id', $data)) {
            throw ValidationException::withMessages(['role_id' => ['You cannot change your own role.']]);
        }
        if (array_key_exists('role_id', $data)) {
            BusinessScope::assertRoleGrantable($actor, $data['role_id']);
        }

        $old = $user->toArray();

        DB::transaction(function () use ($user, $data, $business) {
            $user->update(Arr::except($data, ['role_id', 'branch_id']));

            if (array_key_exists('role_id', $data)) {
                // One role per user per business: replace what was there.
                UserRole::where('user_id', $user->id)->where('business_id', $business->id)->delete();
                if ($data['role_id']) {
                    UserRole::create([
                        'user_id'     => $user->id,
                        'role_id'     => $data['role_id'],
                        'business_id' => $business->id,
                        'tenant_id'   => $business->tenant_id,
                        'branch_id'   => $data['branch_id'] ?? null,
                    ]);
                }
            } elseif (array_key_exists('branch_id', $data)) {
                UserRole::where('user_id', $user->id)->where('business_id', $business->id)
                    ->update(['branch_id' => $data['branch_id']]);
            }
        });

        // A new password or a suspension ends every session the user has open
        // (apart from the one making the change, when users edit themselves).
        if (isset($data['password']) || in_array($data['status'] ?? null, ['inactive', 'suspended'], true)) {
            $keep = $self ? $actor->currentAccessToken()?->id : null;
            $user->tokens()->when($keep, fn ($q) => $q->where('id', '!=', $keep))->delete();
        }

        $this->auditService->record('update', 'users', $user->id, Arr::except($old, ['password']), Arr::except($data, ['password']));

        return response()->json([
            'success' => true,
            'data'    => new UserResource($user->fresh(['roles' => fn ($q) => $q->wherePivot('business_id', $business->id)])),
            'message' => 'User updated successfully.',
        ]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $business = $request->attributes->get('business');
        $user     = $this->findInTenant($business->tenant_id, $id);

        if ($user->id === $request->user()->id) {
            return response()->json(['success' => false, 'message' => 'Cannot delete your own account.'], 422);
        }
        if ($this->isOwnerAccount($user, $business)) {
            return response()->json(['success' => false, 'message' => 'The owner account cannot be deleted.'], 422);
        }

        $this->auditService->record('delete', 'users', $user->id, Arr::except($user->toArray(), ['password']), null);
        $user->tokens()->delete();
        $user->delete();

        return response()->json(['success' => true, 'message' => 'User deleted successfully.']);
    }

    public function assignRole(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'role_id'   => ['required', BusinessScope::assignableRole()],
            'branch_id' => ['nullable', BusinessScope::branch()],
        ]);

        $business = $request->attributes->get('business');
        $user     = $this->findInTenant($business->tenant_id, $id);

        $this->guardOwner($request->user(), $user, $business);
        BusinessScope::assertRoleGrantable($request->user(), (int) $data['role_id']);

        UserRole::firstOrCreate([
            'user_id'     => $user->id,
            'role_id'     => $data['role_id'],
            'business_id' => $business->id,
            'tenant_id'   => $business->tenant_id,
        ], ['branch_id' => $data['branch_id'] ?? null]);

        $this->auditService->record('assign_role', 'users', $user->id, null, ['role_id' => $data['role_id']]);

        return response()->json(['success' => true, 'message' => 'Role assigned successfully.']);
    }

    public function revokeRole(Request $request, string $id): JsonResponse
    {
        $data     = $request->validate(['role_id' => 'required|integer']);
        $business = $request->attributes->get('business');
        $user     = $this->findInTenant($business->tenant_id, $id);

        $this->guardOwner($request->user(), $user, $business);

        UserRole::where('user_id', $user->id)
            ->where('role_id', $data['role_id'])
            ->where('business_id', $business->id)
            ->delete();

        $this->auditService->record('revoke_role', 'users', $user->id, null, ['role_id' => $data['role_id']]);

        return response()->json(['success' => true, 'message' => 'Role revoked successfully.']);
    }

    private function findInTenant(int $tenantId, string $id): User
    {
        return User::whereHas('tenants', fn ($q) => $q->where('tenant_id', $tenantId))->findOrFail($id);
    }

    /** The business owner and the organisation owner. */
    private function isOwnerAccount(User $user, $business): bool
    {
        return (int) $business->owner_id === $user->id
            || $user->tenants()->where('tenants.id', $business->tenant_id)->wherePivot('role', 'owner')->exists();
    }

    /** Only owners (or the owner themself) may change an owner's account or roles. */
    private function guardOwner(User $actor, User $target, $business): void
    {
        if ($actor->id === $target->id || $actor->is_super_admin) {
            return;
        }
        if ($this->isOwnerAccount($target, $business) && !$this->isOwnerAccount($actor, $business)) {
            abort(403, "Only an owner can change the owner's account.");
        }
    }
}
