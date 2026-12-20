<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Segment;
use App\Services\AuditService;
use App\Services\MarketingService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SegmentController extends CrudController
{
    protected string $model = Segment::class;
    protected string $module = 'marketing';

    public function __construct(AuditService $audit, private MarketingService $marketing)
    {
        parent::__construct($audit);
    }

    public static function filterRules(string $prefix = 'filters.'): array
    {
        return [
            rtrim($prefix, '.')            => 'array',
            "{$prefix}group"               => 'nullable|string|max:64',
            "{$prefix}min_spent"           => 'nullable|numeric|min:0',
            "{$prefix}max_spent"           => 'nullable|numeric|min:0',
            "{$prefix}min_orders"          => 'nullable|integer|min:0',
            "{$prefix}bought_within_days"  => 'nullable|integer|min:1|max:3650',
            "{$prefix}not_bought_days"     => 'nullable|integer|min:1|max:3650',
            "{$prefix}min_points"          => 'nullable|numeric|min:0',
            "{$prefix}has_phone"           => 'boolean',
            "{$prefix}has_email"           => 'boolean',
            "{$prefix}owes"                => 'boolean',
        ];
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        return [
            'name'        => [$record ? 'sometimes' : 'required', 'string', 'max:255'],
            'description' => 'nullable|string|max:255',
        ] + self::filterRules();
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        $data['filters'] = array_filter($data['filters'] ?? ($record?->filters ?? []), fn ($v) => $v !== null && $v !== '' && $v !== false);
        return $data;
    }

    protected function present(Model $record): array
    {
        return $record->toArray() + ['customers_count' => $this->marketing->segmentCount($record)];
    }

    /** How many customers a set of filters would match, while building a segment. */
    public function preview(Request $request): JsonResponse
    {
        $filters = $request->validate(self::filterRules())['filters'] ?? [];
        $query = $this->marketing->segmentQuery(array_filter((array) $filters, fn ($v) => $v !== null && $v !== ''));
        return response()->json(['success' => true, 'data' => ['count' => $query->count(), 'sample' => $query->limit(5)->get(['id', 'name', 'phone'])]]);
    }

    public function members(Request $request, string $id): JsonResponse
    {
        $page = $this->marketing->segmentQuery($this->find($request, $id)->filters ?? [])->paginate(min((int) $request->query('per_page', 25), 100));
        return response()->json(['success' => true, 'data' => $page->items(), 'meta' => [
            'current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total(),
        ]]);
    }

    public function export(Request $request, string $id): StreamedResponse
    {
        $segment = $this->find($request, $id);
        $query = $this->marketing->segmentQuery($segment->filters ?? []);
        return self::csv(str($segment->name)->slug() . '-customers.csv', $query);
    }

    public static function csv(string $filename, $query): StreamedResponse
    {
        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Name', 'Phone', 'Email', 'Group', 'Orders', 'Total spent', 'Points']);
            $query->chunk(500, function ($rows) use ($out) {
                foreach ($rows as $c) {
                    fputcsv($out, [$c->name, $c->phone, $c->email, $c->customer_group, $c->orders_count, round((float) $c->total_spent, 2), (float) $c->loyalty_points]);
                }
            });
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv']);
    }
}
