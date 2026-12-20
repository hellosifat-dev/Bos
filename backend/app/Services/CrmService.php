<?php

namespace App\Services;

use App\Models\Activity;
use App\Models\Business;
use App\Models\Customer;
use App\Models\Deal;
use App\Models\Lead;
use App\Models\Order;
use App\Models\PipelineStage;
use App\Models\Product;
use App\Models\Quotation;
use App\Services\NotifyService;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Leads, the deal pipeline, follow-ups and quotations. */
class CrmService
{
    public const DEFAULT_STAGES = [
        ['New', 10, 'open'], ['Contacted', 25, 'open'], ['Proposal sent', 50, 'open'],
        ['Negotiation', 75, 'open'], ['Won', 100, 'won'], ['Lost', 0, 'lost'],
    ];

    public function __construct(private SalesService $sales) {}

    /** Every business starts with a ready pipeline. */
    public function ensureStages(Business $business): void
    {
        if (PipelineStage::where('business_id', $business->id)->exists()) {
            return;
        }
        foreach (self::DEFAULT_STAGES as $i => [$name, $probability, $kind]) {
            PipelineStage::create([
                'tenant_id' => $business->tenant_id, 'business_id' => $business->id,
                'name' => $name, 'position' => $i, 'probability' => $probability, 'kind' => $kind,
            ]);
        }
    }

    /** Turn a lead into a customer, and optionally open a deal for it. */
    public function convertLead(Lead $lead, ?array $deal = null): array
    {
        if ($lead->status === 'converted') {
            throw ValidationException::withMessages(['status' => ['This lead is already a customer.']]);
        }

        return DB::transaction(function () use ($lead, $deal) {
            $customer = $lead->customer ?? Customer::create([
                'name' => $lead->company ?: $lead->name, 'email' => $lead->email, 'phone' => $lead->phone,
                'notes' => $lead->company ? "Contact: {$lead->name}" : null, 'status' => 'active',
            ]);
            $lead->update(['status' => 'converted', 'customer_id' => $customer->id]);
            Activity::where('subject_type', Lead::class)->where('subject_id', $lead->id)
                ->update(['subject_type' => Customer::class, 'subject_id' => $customer->id]);

            $created = null;
            if ($deal !== null) {
                $this->ensureStages(app('current_business'));
                $created = Deal::create([
                    'title' => $deal['title'] ?? ($customer->name . ' deal'),
                    'customer_id' => $customer->id, 'lead_id' => $lead->id,
                    'stage_id' => $deal['stage_id'] ?? PipelineStage::where('kind', 'open')->orderBy('position')->value('id'),
                    'value' => $deal['value'] ?? $lead->estimated_value ?? 0,
                    'expected_close' => $deal['expected_close'] ?? null,
                    'owner_id' => $lead->owner_id ?? auth()->id(),
                ]);
            }
            return ['customer' => $customer, 'deal' => $created];
        });
    }

    /** Move a deal to a stage; a won or lost stage closes it. */
    public function moveDeal(Deal $deal, PipelineStage $stage, ?string $lostReason = null): Deal
    {
        $status = match ($stage->kind) { 'won' => 'won', 'lost' => 'lost', default => 'open' };
        $deal->update([
            'stage_id' => $stage->id,
            'status' => $status,
            'closed_at' => $status === 'open' ? null : ($deal->closed_at ?? now()),
            'lost_reason' => $status === 'lost' ? ($lostReason ?? $deal->lost_reason) : null,
        ]);
        return $deal->fresh(['stage', 'customer', 'owner']);
    }

    public function notifyAssignee(Activity $activity): void
    {
        if ($activity->assigned_to && (int) $activity->assigned_to !== (int) auth()->id() && $activity->assignee) {
            $when = $activity->due_at ? ' by ' . $activity->due_at->format('j M, g:i a') : '';
            app(NotifyService::class)->user($activity->assignee, app('current_business'), 'New follow-up for you',
                "{$activity->title}{$when}", '/app/crm/activities', 'crm');
        }
    }

    // ---------------------------------------------------------------- quotations

    public function saveQuotation(Business $business, array $data, ?Quotation $quote = null): Quotation
    {
        if ($quote && !in_array($quote->status, ['draft', 'sent'], true)) {
            throw ValidationException::withMessages(['status' => ['Only draft or sent quotations can be edited.']]);
        }

        return DB::transaction(function () use ($business, $data, $quote) {
            if (!$quote) {
                Business::whereKey($business->id)->lockForUpdate()->first();
                $sequence = (int) Quotation::withoutGlobalScopes()->where('business_id', $business->id)->max('sequence') + 1;
                $quote = Quotation::create([
                    'sequence' => $sequence, 'number' => sprintf('QT-%06d', $sequence), 'status' => 'draft',
                    'customer_id' => $data['customer_id'], 'quote_date' => $data['quote_date'] ?? now()->toDateString(),
                    'created_by' => auth()->id(),
                ]);
            }
            $quote->update(array_intersect_key($data, array_flip(['customer_id', 'deal_id', 'quote_date', 'valid_until', 'notes', 'terms'])) + [
                'valid_until' => $data['valid_until'] ?? $quote->valid_until ?? now()->addDays(15)->toDateString(),
                'discount' => (float) ($data['discount'] ?? $quote->discount ?? 0),
            ]);
            if (isset($data['items'])) {
                $quote->items()->delete();
                $this->writeQuoteItems($quote, $data['items'], (float) $quote->discount);
            }
            return $quote->fresh(['items', 'customer', 'deal']);
        });
    }

    /** Same arithmetic as a sales order, so the converted order matches the quote to the paisa. */
    private function writeQuoteItems(Quotation $quote, array $items, float $orderDiscount): void
    {
        if (!$items) {
            throw ValidationException::withMessages(['items' => ['Add at least one item.']]);
        }
        $items = app(WholesaleService::class)->applyPrices($quote->customer_id, $items);
        $prepared = [];
        foreach ($items as $i => $line) {
            $product = Product::find($line['product_id']);
            if (!$product || $product->status !== 'active') {
                throw ValidationException::withMessages(["items.{$i}.product_id" => ['Product is not available.']]);
            }
            $qty   = (float) $line['quantity'];
            $price = isset($line['unit_price']) ? (float) $line['unit_price'] : (float) $product->sell_price;
            $gross = round($qty * $price, 2);
            $disc  = min(round((float) ($line['discount'] ?? 0), 2), $gross);
            $prepared[] = compact('product', 'qty', 'price', 'gross', 'disc') + ['net' => round($gross - $disc, 2), 'line_discount' => $disc];
        }
        $netSum = array_sum(array_column($prepared, 'net'));
        $orderDiscount = round(min(max($orderDiscount, 0), $netSum), 2);
        $remaining = $orderDiscount;
        $last = count($prepared) - 1;
        $subtotal = $discounts = $tax = $total = 0.0;

        foreach ($prepared as $idx => $p) {
            $share = $idx === $last ? $remaining : ($netSum > 0 ? round($orderDiscount * $p['net'] / $netSum, 2) : 0.0);
            $share = min($share, $p['net']);
            $remaining = round($remaining - $share, 2);
            $taxable = round($p['net'] - $share, 2);
            $lineTax = round($taxable * (float) $p['product']->tax_rate / 100, 2);
            $quote->items()->create([
                'product_id' => $p['product']->id, 'name' => $p['product']->name, 'sku' => $p['product']->sku,
                'quantity' => $p['qty'], 'unit_price' => $p['price'], 'discount' => $p['line_discount'],
                'tax_rate' => (float) $p['product']->tax_rate, 'tax_amount' => $lineTax, 'line_total' => round($taxable + $lineTax, 2),
            ]);
            $subtotal += $p['gross'];
            $discounts += $p['disc'] + $share;
            $tax += $lineTax;
            $total += $taxable + $lineTax;
        }
        $quote->update([
            'subtotal' => round($subtotal, 2), 'discount_total' => round($discounts, 2),
            'tax_total' => round($tax, 2), 'total' => round($total, 2),
        ]);
    }

    public function setQuoteStatus(Quotation $quote, string $status): Quotation
    {
        $allowed = ['sent' => ['draft', 'sent'], 'accepted' => ['draft', 'sent'], 'declined' => ['draft', 'sent']];
        if (!in_array($quote->status, $allowed[$status], true)) {
            throw ValidationException::withMessages(['status' => ["A {$quote->status} quotation cannot be marked {$status}."]]);
        }
        if ($status === 'accepted' && $quote->expired) {
            throw ValidationException::withMessages(['status' => ['This quotation has expired. Update the valid-until date first.']]);
        }
        $quote->update(['status' => $status]);

        // Keep the pipeline in step with the customer's answer.
        if ($quote->deal && $quote->deal->status === 'open') {
            $kind = ['accepted' => 'won', 'declined' => null, 'sent' => null][$status];
            $stage = $kind ? PipelineStage::where('kind', $kind)->first() : PipelineStage::where('name', 'Proposal sent')->first();
            if ($stage && ($kind || $status === 'sent')) {
                $this->moveDeal($quote->deal, $stage);
            }
        }
        return $quote->fresh(['items', 'customer', 'deal', 'order']);
    }

    /**
     * Turn an accepted (or sent) quotation into a sales order. complete=true
     * makes it an invoice straight away: stock goes out and the customer owes
     * the total, due on their payment terms.
     */
    public function convertQuotation(Business $business, Quotation $quote, bool $complete, ?string $dueDate = null): Order
    {
        if (!in_array($quote->status, ['sent', 'accepted', 'draft'], true)) {
            throw ValidationException::withMessages(['status' => ['This quotation was already turned into an order or was declined.']]);
        }
        return DB::transaction(function () use ($business, $quote, $complete, $dueDate) {
            $order = $this->sales->create($business, [
                'channel' => 'manual', 'customer_id' => $quote->customer_id,
                'notes' => trim("From quotation {$quote->number}. " . ($quote->notes ?? '')),
                'discount' => (float) $quote->discount, 'due_date' => $dueDate,
                'items' => $quote->items->map(fn ($i) => [
                    'product_id' => $i->product_id, 'quantity' => (float) $i->quantity,
                    'unit_price' => (float) $i->unit_price, 'discount' => (float) $i->discount,
                ])->all(),
                'complete' => $complete,
            ]);
            $quote->update(['status' => 'converted', 'order_id' => $order->id]);
            if ($quote->deal && $quote->deal->status === 'open' && ($won = PipelineStage::where('kind', 'won')->first())) {
                $this->moveDeal($quote->deal, $won);
            }
            return $order;
        });
    }
}
