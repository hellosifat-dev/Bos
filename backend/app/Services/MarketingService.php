<?php

namespace App\Services;

use App\Models\Business;
use App\Models\CommissionEntry;
use App\Models\CommissionRule;
use App\Models\Coupon;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\LoyaltyTransaction;
use App\Models\Order;
use App\Models\Segment;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Coupons, loyalty points and sales commission: everything that happens
 * around a sale beyond stock and the ledger.
 */
class MarketingService
{
    public const LOYALTY_DEFAULTS = ['enabled' => false, 'spend_per_point' => 100, 'point_value' => 1, 'min_redeem' => 0];

    public function loyaltySettings(Business $business): array
    {
        return array_merge(self::LOYALTY_DEFAULTS, (array) ($business->settings['loyalty'] ?? []));
    }

    /** The coupon behind $code, checked against an order of $amount. */
    public function coupon(string $code, float $amount): Coupon
    {
        $coupon = Coupon::whereRaw('upper(code) = ?', [strtoupper(trim($code))])->first();
        $problem = $coupon ? $coupon->problemFor($amount) : 'No such code.';
        if ($problem) {
            throw ValidationException::withMessages(['coupon_code' => [$problem]]);
        }
        return $coupon;
    }

    /**
     * Work out the discounts a new order gets from a coupon and from points,
     * reserve them (coupon use, points taken off the customer) and return the
     * fields to store on the order. $net is the order value after line and
     * manual discounts, before tax.
     */
    public function reserve(Business $business, array $data, float $net): array
    {
        $fields = ['coupon_id' => null, 'coupon_discount' => 0, 'loyalty_points_used' => 0, 'loyalty_discount' => 0];

        if (!empty($data['coupon_code'])) {
            $coupon = $this->coupon($data['coupon_code'], $net);
            $coupon = Coupon::whereKey($coupon->id)->lockForUpdate()->first();
            if ($problem = $coupon->problemFor($net)) {
                throw ValidationException::withMessages(['coupon_code' => [$problem]]);
            }
            $fields['coupon_id'] = $coupon->id;
            $fields['coupon_discount'] = $coupon->discountFor($net);
            $coupon->increment('used_count');
            $net -= $fields['coupon_discount'];
        }

        $points = round((float) ($data['loyalty_points'] ?? 0), 2);
        if ($points > 0) {
            $settings = $this->loyaltySettings($business);
            $customer = isset($data['customer_id']) ? Customer::whereKey($data['customer_id'])->lockForUpdate()->first() : null;
            $problem = match (true) {
                !$settings['enabled']                             => 'Loyalty points are switched off.',
                !$customer                                        => 'Choose the customer whose points to use.',
                $points > (float) $customer->loyalty_points + 0.004 => 'The customer has only ' . (float) $customer->loyalty_points . ' points.',
                $points < (float) $settings['min_redeem']         => 'Use at least ' . $settings['min_redeem'] . ' points.',
                default                                           => null,
            };
            if ($problem) {
                throw ValidationException::withMessages(['loyalty_points' => [$problem]]);
            }
            $value = round(min($points * (float) $settings['point_value'], max($net, 0)), 2);
            // Only take the points the discount actually needs.
            $points = (float) $settings['point_value'] > 0 ? round($value / (float) $settings['point_value'], 2) : 0;
            $fields['loyalty_points_used'] = $points;
            $fields['loyalty_discount'] = $value;
            $this->movePoints($customer, -$points, 'redeem', null, 'Used at checkout');
        }

        return $fields;
    }

    /** Link the redemption made in reserve() to the order once it exists. */
    public function attach(Order $order): void
    {
        if ((float) $order->loyalty_points_used > 0) {
            LoyaltyTransaction::where('customer_id', $order->customer_id)->whereNull('order_id')->where('type', 'redeem')
                ->latest('id')->limit(1)->update(['order_id' => $order->id, 'note' => "Used on {$order->number}"]);
        }
    }

    /** A draft was cancelled: give back the coupon use and the points. */
    public function release(Order $order): void
    {
        if ($order->coupon_id) {
            Coupon::whereKey($order->coupon_id)->where('used_count', '>', 0)->decrement('used_count');
        }
        if ((float) $order->loyalty_points_used > 0 && $order->customer) {
            $this->movePoints($order->customer, (float) $order->loyalty_points_used, 'reverse', $order, "Cancelled {$order->number}");
        }
    }

    /** A sale was completed: earn points and commission. */
    public function afterComplete(Order $order): void
    {
        $settings = $this->loyaltySettings($order->business);
        $base = max((float) $order->total, 0);

        if ($settings['enabled'] && $order->customer && (float) $settings['spend_per_point'] > 0) {
            $earned = floor($base / (float) $settings['spend_per_point']);
            if ($earned > 0) {
                $order->update(['loyalty_points_earned' => $earned]);
                $this->movePoints($order->customer, $earned, 'earn', $order, "Earned on {$order->number}");
            }
        }

        $employee = $order->created_by ? Employee::where('user_id', $order->created_by)->first() : null;
        $rule = $employee ? CommissionRule::where('employee_id', $employee->id)->where('active', true)->first() : null;
        if ($rule && $base >= (float) $rule->min_sale) {
            CommissionEntry::create([
                'employee_id' => $employee->id, 'order_id' => $order->id, 'base' => $base, 'rate' => $rule->rate,
                'amount' => round($base * (float) $rule->rate / 100, 2), 'note' => "Sale {$order->number}",
            ]);
        }
    }

    /** Goods worth $value came back: take back the matching points and commission. */
    public function afterReturn(Order $order, float $value): void
    {
        $total = (float) $order->total;
        if ($total <= 0 || $value <= 0) {
            return;
        }
        $share = min($value / $total, 1);

        if ((float) $order->loyalty_points_earned > 0 && $order->customer) {
            $points = min(round((float) $order->loyalty_points_earned * $share, 2), (float) $order->customer->loyalty_points);
            if ($points > 0) {
                $this->movePoints($order->customer, -$points, 'reverse', $order, "Return on {$order->number}");
            }
        }

        $entry = CommissionEntry::where('order_id', $order->id)->where('amount', '>', 0)->first();
        if ($entry) {
            CommissionEntry::create([
                'employee_id' => $entry->employee_id, 'order_id' => $order->id, 'base' => -round($value, 2), 'rate' => $entry->rate,
                'amount' => -round($value * (float) $entry->rate / 100, 2), 'note' => "Return on {$order->number}",
            ]);
        }
    }

    public function movePoints(Customer $customer, float $points, string $type, ?Order $order = null, ?string $note = null): LoyaltyTransaction
    {
        return DB::transaction(function () use ($customer, $points, $type, $order, $note) {
            $customer = Customer::whereKey($customer->id)->lockForUpdate()->first();
            if ((float) $customer->loyalty_points + $points < -0.004) {
                throw ValidationException::withMessages(['points' => ['The customer does not have that many points.']]);
            }
            $customer->update(['loyalty_points' => round((float) $customer->loyalty_points + $points, 2)]);
            return LoyaltyTransaction::create([
                'customer_id' => $customer->id, 'order_id' => $order?->id, 'type' => $type,
                'points' => round($points, 2), 'note' => $note, 'created_by' => auth()->id(),
            ]);
        });
    }

    /**
     * Customers matching a segment's filters:
     * group, min_spent, max_spent, min_orders, bought_within_days, not_bought_days, min_points, has_phone, has_email, owes.
     */
    public function segmentQuery(array $f): Builder
    {
        $spent = fn ($q) => $q->whereIn('status', ['completed', 'returned']);
        $q = Customer::query()->where('status', 'active')
            ->withCount(['orders' => $spent])
            ->withSum(['orders as total_spent' => $spent], DB::raw('total - returned_total'))
            ->withMax(['orders as last_order_at' => $spent], 'created_at');

        if (!empty($f['group'])) {
            $q->where('customer_group', $f['group']);
        }
        if (isset($f['min_points']) && $f['min_points'] !== '') {
            $q->where('loyalty_points', '>=', (float) $f['min_points']);
        }
        if (!empty($f['has_phone'])) {
            $q->whereNotNull('phone')->where('phone', '!=', '');
        }
        if (!empty($f['has_email'])) {
            $q->whereNotNull('email')->where('email', '!=', '');
        }
        $having = fn (string $col) => DB::raw("(select coalesce(sum(total - returned_total), 0) from orders where orders.customer_id = customers.id and orders.status in ('completed','returned'))");
        if (isset($f['min_spent']) && $f['min_spent'] !== '') {
            $q->where($having('spent'), '>=', (float) $f['min_spent']);
        }
        if (isset($f['max_spent']) && $f['max_spent'] !== '') {
            $q->where($having('spent'), '<=', (float) $f['max_spent']);
        }
        if (isset($f['min_orders']) && $f['min_orders'] !== '') {
            $q->has('orders', '>=', (int) $f['min_orders'], 'and', $spent);
        }
        if (!empty($f['bought_within_days'])) {
            $q->whereHas('orders', fn ($o) => $spent($o)->where('created_at', '>=', now()->subDays((int) $f['bought_within_days'])));
        }
        if (!empty($f['not_bought_days'])) {
            $q->whereHas('orders', $spent)
              ->whereDoesntHave('orders', fn ($o) => $spent($o)->where('created_at', '>=', now()->subDays((int) $f['not_bought_days'])));
        }
        if (!empty($f['owes'])) {
            $q->whereHas('orders', fn ($o) => $o->where('status', 'completed')->whereRaw('total - returned_total - paid_total + refunded_total > 0.004'));
        }
        return $q->orderBy('name');
    }

    public function segmentCount(Segment $segment): int
    {
        return $this->segmentQuery($segment->filters ?? [])->count();
    }
}
