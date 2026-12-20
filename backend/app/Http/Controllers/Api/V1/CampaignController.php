<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Campaign;
use App\Services\AuditService;
use App\Services\MarketingService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A campaign is a message for a segment, with an optional coupon. BOS keeps
 * the list and the record; the message goes out through whatever SMS or email
 * tool the business already uses (download the audience as CSV).
 */
class CampaignController extends CrudController
{
    protected string $model = Campaign::class;
    protected string $module = 'marketing';
    protected array $filters = ['status', 'channel'];
    protected string $orderBy = 'id';
    protected string $orderDir = 'desc';

    public function __construct(AuditService $audit, private MarketingService $marketing)
    {
        parent::__construct($audit);
    }

    protected function query(Request $request): Builder
    {
        return parent::query($request)->with(['segment:id,name,filters', 'coupon:id,code,used_count']);
    }

    protected function present(Model $record): array
    {
        $audience = $record->status === 'sent' || !$record->segment ? $record->audience_count : $this->marketing->segmentCount($record->segment);
        return ['audience' => $audience] + $record->toArray();
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'       => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'channel'    => 'in:sms,email,social,other',
            'segment_id' => ['nullable', $this->inBusiness('segments')],
            'coupon_id'  => ['nullable', $this->inBusiness('coupons')],
            'message'    => 'nullable|string|max:2000',
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        if ($record && $record->status === 'sent') {
            abort(422, 'A sent campaign cannot be changed. Copy it into a new one.');
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
        }
        return $data;
    }

    public function send(Request $request, string $id): JsonResponse
    {
        $campaign = $this->find($request, $id);
        abort_if($campaign->status === 'sent', 422, 'This campaign is already marked as sent.');
        $count = $campaign->segment ? $this->marketing->segmentCount($campaign->segment) : 0;
        $campaign->update(['status' => 'sent', 'sent_at' => now(), 'audience_count' => $count]);
        $this->audit->record('update', 'marketing', $campaign->id, null, ['sent_to' => $count]);

        return response()->json(['success' => true, 'message' => "Marked as sent to {$count} customers.", 'data' => $this->present($campaign)]);
    }

    public function audience(Request $request, string $id): StreamedResponse
    {
        $campaign = $this->find($request, $id);
        abort_unless($campaign->segment, 422, 'Choose a segment for this campaign first.');
        return SegmentController::csv(str($campaign->name)->slug() . '-audience.csv', $this->marketing->segmentQuery($campaign->segment->filters ?? []));
    }
}
