<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AppRegistry;
use App\Services\AuditService;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The business's apps: which exist, which are switched on, and the business types. */
class AppController extends Controller
{
    public function __construct(private AppRegistry $apps, private AuditService $audit) {}

    public function index(): JsonResponse
    {
        $business = app('current_business');

        return response()->json(['success' => true, 'data' => [
            'apps'           => $this->apps->describe($business),
            'business_types' => $this->apps->typesOf($business),
            'types'          => collect($this->apps->types())->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            'customised'     => in_array('_set', (array) $business->modules_enabled, true),
        ]]);
    }

    /** Switch apps on or off (owner, or anyone who may edit the business). */
    public function update(Request $request): JsonResponse
    {
        $business = app('current_business');
        $user = $request->user();
        if (!BusinessScope::isOwner($user) && !BusinessScope::can($user, 'businesses.edit')) {
            return response()->json(['success' => false, 'message' => 'Only the owner or a business admin can switch apps on or off.'], 403);
        }

        $data = $request->validate([
            'apps'   => 'present|array',
            'apps.*' => ['string', Rule::in(array_keys($this->apps->apps()))],
            'reset'  => 'sometimes|boolean',
        ]);

        $old = $this->apps->enabled($business);
        if ($data['reset'] ?? false) {
            $business->update(['modules_enabled' => null]);
        } else {
            $this->apps->setEnabled($business, $data['apps']);
        }
        $this->audit->record('update', 'settings', $business->id, ['apps' => $old], ['apps' => $this->apps->enabled($business->fresh())]);

        return $this->index();
    }
}
