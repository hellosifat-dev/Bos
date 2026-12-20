<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Lead;
use App\Services\AuditService;
use App\Services\CrmService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class LeadController extends CrudController
{
    protected string $model = Lead::class;
    protected string $module = 'crm';
    protected array $searchable = ['name', 'company', 'email', 'phone'];
    protected array $filters = ['status', 'source', 'owner_id'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    public const SOURCES = ['walk_in', 'phone', 'website', 'facebook', 'referral', 'event', 'other'];

    public function __construct(AuditService $audit, private CrmService $crm)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->with(['owner:id,first_name,last_name', 'customer:id,name']);
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'            => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'company'         => 'nullable|string|max:255',
            'email'           => 'nullable|email|max:255',
            'phone'           => 'nullable|string|max:50',
            'source'          => 'nullable|in:' . implode(',', self::SOURCES),
            'status'          => 'in:new,contacted,qualified,lost',
            'estimated_value' => 'nullable|numeric|min:0',
            'owner_id'        => ['nullable', \Illuminate\Validation\Rule::exists('tenant_users', 'user_id')->where('tenant_id', app('current_business')->tenant_id)],
            'notes'           => 'nullable|string',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if (!$record && !array_key_exists('owner_id', $data)) {
            $data['owner_id'] = $request->user()->id;
        }
        if ($record && $record->status === 'converted' && isset($data['status'])) {
            throw \Illuminate\Validation\ValidationException::withMessages(['status' => ['This lead is already a customer.']]);
        }
        return $data;
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->status === 'converted' ? 'This lead became a customer. Keep it for the history.' : null;
    }

    public function convert(Request $request, string $id): JsonResponse
    {
        $lead = $this->find($request, $id);
        $data = $request->validate([
            'create_deal'          => 'boolean',
            'deal.title'           => 'nullable|string|max:255',
            'deal.value'           => 'nullable|numeric|min:0',
            'deal.stage_id'        => ['nullable', $this->inBusiness('pipeline_stages')],
            'deal.expected_close'  => 'nullable|date',
        ]);
        $result = $this->crm->convertLead($lead, !empty($data['create_deal']) ? ($data['deal'] ?? []) : null);
        $this->audit->record('update', 'crm', $lead->id, null, ['converted_to_customer' => $result['customer']->id]);

        return response()->json(['success' => true, 'message' => "{$result['customer']->name} is now a customer.", 'data' => $result]);
    }
}
