<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Branch\StoreBranchRequest;
use App\Http\Requests\Branch\UpdateBranchRequest;
use App\Http\Resources\BranchResource;
use App\Models\Branch;
use App\Services\AuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BranchController extends Controller
{
    public function __construct(private AuditService $auditService) {}

    public function index(Request $request): JsonResponse
    {
        $businessId = $request->header('X-Business-ID');
        $tenantId   = $request->header('X-Tenant-ID');

        $branches = Branch::where('tenant_id', $tenantId)
            ->where('business_id', $businessId)
            ->with(['manager'])
            ->when($request->search, fn($q) => $q->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($request->search) . '%']))
            ->when($request->status, fn($q) => $q->where('status', $request->status))
            ->orderBy('name')
            ->paginate(\App\Support\BusinessScope::perPage($request->per_page));

        return response()->json([
            'success' => true,
            'data'    => BranchResource::collection($branches),
            'meta'    => [
                'current_page' => $branches->currentPage(),
                'last_page'    => $branches->lastPage(),
                'per_page'     => $branches->perPage(),
                'total'        => $branches->total(),
            ],
        ]);
    }

    public function store(StoreBranchRequest $request): JsonResponse
    {
        $data                = $request->validated();
        $business            = $request->attributes->get('business');
        $data['business_id'] = $business->id;
        $data['tenant_id']   = $business->tenant_id;

        $max = $business->tenant->max_branches_per_business;
        if ($max !== -1 && Branch::where('business_id', $business->id)->count() >= $max) {
            return response()->json([
                'success' => false,
                'message' => "Your plan allows a maximum of {$max} branches per business.",
            ], 422);
        }

        if (!empty($data['is_headquarters'])) {
            Branch::where('business_id', $business->id)->update(['is_headquarters' => false]);
        }

        $branch = Branch::create($data);

        $this->auditService->record('create', 'branches', $branch->id, null, $data);

        return response()->json([
            'success' => true,
            'data'    => new BranchResource($branch),
            'message' => 'Branch created successfully.',
        ], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $branch = Branch::where('tenant_id', $request->header('X-Tenant-ID'))
            ->where('business_id', $request->header('X-Business-ID'))
            ->with(['manager'])
            ->findOrFail($id);

        return response()->json([
            'success' => true,
            'data'    => new BranchResource($branch),
        ]);
    }

    public function update(UpdateBranchRequest $request, string $id): JsonResponse
    {
        $branch = Branch::where('tenant_id', $request->header('X-Tenant-ID'))
            ->where('business_id', $request->header('X-Business-ID'))
            ->findOrFail($id);

        $old  = $branch->toArray();
        $data = $request->validated();

        // Exactly one headquarters per business.
        if (array_key_exists('is_headquarters', $data)) {
            if ($data['is_headquarters']) {
                Branch::where('business_id', $branch->business_id)->where('id', '!=', $branch->id)->update(['is_headquarters' => false]);
            } elseif ($branch->is_headquarters) {
                return response()->json([
                    'success' => false,
                    'message' => 'Make another branch the headquarters first.',
                ], 422);
            }
        }

        $branch->update($data);

        $this->auditService->record('update', 'branches', $branch->id, $old, $data);

        return response()->json([
            'success' => true,
            'data'    => new BranchResource($branch->fresh()),
            'message' => 'Branch updated successfully.',
        ]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $branch = Branch::where('tenant_id', $request->header('X-Tenant-ID'))
            ->where('business_id', $request->header('X-Business-ID'))
            ->findOrFail($id);

        if ($branch->is_headquarters) {
            return response()->json([
                'success' => false,
                'message' => 'Cannot delete the headquarters branch.',
            ], 422);
        }

        $this->auditService->record('delete', 'branches', $branch->id, $branch->toArray(), null);
        $branch->delete();

        return response()->json([
            'success' => true,
            'message' => 'Branch deleted successfully.',
        ]);
    }
}
