<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\Appointment;
use App\Models\Business;
use App\Models\Product;
use App\Models\User;
use App\Services\NotifyService;
use App\Services\SalesService;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Bookings for services (haircut, consultation, repair) with a staff member, paid at the till. */
class AppointmentController extends CrudController
{
    protected string $model = Appointment::class;
    protected string $module = 'appointments';
    protected array $searchable = ['contact_name', 'contact_phone'];
    protected array $with = ['customer:id,name,phone', 'staff:id,first_name,last_name', 'service:id,name,sell_price,duration_minutes'];
    protected array $filters = ['staff_id', 'status', 'customer_id'];
    protected string $orderBy = 'starts_at';

    /** Status changes a person can make; "completed" only comes from checkout. */
    private const MOVES = [
        'booked'    => ['confirmed', 'arrived', 'no_show', 'cancelled'],
        'confirmed' => ['booked', 'arrived', 'no_show', 'cancelled'],
        'arrived'   => ['confirmed', 'cancelled'],
        'no_show'   => ['booked'],
        'cancelled' => ['booked'],
        'completed' => [],
    ];

    protected function query(Request $request): Builder
    {
        return parent::query($request)
            ->when($request->query('from'), fn ($q, $v) => $q->where('starts_at', '>=', Carbon::parse($v)))
            ->when($request->query('to'), fn ($q, $v) => $q->where('starts_at', '<', Carbon::parse($v)));
    }

    protected function rules(Request $request, ?Model $record = null): array
    {
        $business = app('current_business');
        $req = $record ? 'sometimes' : 'required';
        return [
            'product_id'    => [$req, Rule::exists('products', 'id')->where('business_id', $business->id)->where('type', 'service')->whereNull('deleted_at')],
            'staff_id'      => ['nullable', BusinessScope::member()],
            'starts_at'     => [$req, 'date'],
            'ends_at'       => 'nullable|date|after:starts_at',
            'customer_id'   => ['nullable', Rule::exists('customers', 'id')->where('business_id', $business->id)],
            'contact_name'  => ['nullable', 'string', 'max:120', Rule::requiredIf(!$record && !$request->input('customer_id'))],
            'contact_phone' => 'nullable|string|max:40',
            'price'         => 'nullable|numeric|min:0',
            'notes'         => 'nullable|string|max:1000',
            'status'        => $record ? ['sometimes', Rule::in(Appointment::STATUSES)] : 'sometimes|in:booked,confirmed',
            'branch_id'     => ['nullable', $this->inBusiness('branches')],
        ];
    }

    protected function prepare(array $data, Request $request, ?Model $record = null): array
    {
        /** @var Appointment|null $record */
        if ($record?->status === 'completed' && array_diff(array_keys($data), ['notes'])) {
            throw ValidationException::withMessages(['status' => ['This visit is paid. Only the notes can change.']]);
        }
        if (isset($data['status']) && $record && $data['status'] !== $record->status
            && !in_array($data['status'], self::MOVES[$record->status] ?? [], true)) {
            throw ValidationException::withMessages(['status' => [$data['status'] === 'completed'
                ? 'Take payment to complete the visit.'
                : "A {$record->status} booking cannot be marked {$data['status']}."]]);
        }

        $service = Product::find($data['product_id'] ?? $record?->product_id);
        if (isset($data['starts_at'])) {
            $data['starts_at'] = Carbon::parse($data['starts_at'])->utc();
        }
        if (isset($data['ends_at'])) {
            $data['ends_at'] = Carbon::parse($data['ends_at'])->utc();
        } elseif (isset($data['starts_at']) || isset($data['product_id'])) {
            // Keep the length of the visit: the service's duration, or what it was.
            $start = $data['starts_at'] ?? $record->starts_at;
            $minutes = isset($data['product_id']) || !$record
                ? ($service?->duration_minutes ?: 30)
                : $record->starts_at->diffInMinutes($record->ends_at);
            $data['ends_at'] = $start->copy()->addMinutes($minutes);
        }
        if (!$record && !isset($data['price'])) {
            $data['price'] = (float) ($service?->sell_price ?? 0);
        }
        if (!$record) {
            $data['created_by'] = $request->user()->id;
            $data['status'] ??= 'booked';
        }

        $staff = array_key_exists('staff_id', $data) ? $data['staff_id'] : $record?->staff_id;
        $status = $data['status'] ?? $record?->status ?? 'booked';
        if ($staff && in_array($status, Appointment::HOLDING, true)) {
            $start = $data['starts_at'] ?? $record->starts_at;
            $end = $data['ends_at'] ?? $record->ends_at;
            $clash = Appointment::overlapping((int) $staff, $start, $end, $record?->id)->with('service:id,name')->first();
            if ($clash) {
                $tz = app('current_business')->timezone ?: 'UTC';
                $name = User::find($staff)?->first_name ?? 'This person';
                throw ValidationException::withMessages(['starts_at' => [sprintf('%s is booked %s to %s (%s). Pick another time or person.',
                    $name, $clash->starts_at->setTimezone($tz)->format('g:i A'), $clash->ends_at->setTimezone($tz)->format('g:i A'), $clash->service?->name ?? 'a visit')]]);
            }
        }
        return $data;
    }

    protected function afterSave(Model $record, array $data, Request $request): void
    {
        /** @var Appointment $record */
        $newStaff = $record->wasRecentlyCreated || $record->wasChanged('staff_id');
        if ($record->staff_id && $record->staff_id !== $request->user()->id && ($newStaff || $record->wasChanged('starts_at'))) {
            $business = app('current_business');
            $when = $record->starts_at->copy()->setTimezone($business->timezone ?: 'UTC')->format('D j M, g:i A');
            app(NotifyService::class)->user(User::find($record->staff_id), $business,
                ($newStaff ? 'New booking: ' : 'Booking moved: ') . ($record->service?->name ?? 'a visit'),
                ($record->customer?->name ?? $record->contact_name ?? 'A customer') . ", {$when}", '/app/appointments?date=' . $record->starts_at->copy()->setTimezone($business->timezone ?: 'UTC')->toDateString());
        }
    }

    protected function beforeDelete(Model $record): ?string
    {
        return $record->order_id ? 'This visit is paid; it stays in the books. Cancel it instead.' : null;
    }

    /** One day for the front desk: who works, and every booking. */
    public function day(Request $request): JsonResponse
    {
        $business = app('current_business');
        $tz = $business->timezone ?: 'UTC';
        $date = Carbon::parse($request->query('date', now($tz)->toDateString()), $tz)->startOfDay();
        $settings = $this->settingsOf($business);

        $appointments = Appointment::with($this->with)
            ->where('starts_at', '>=', $date->copy()->utc())->where('starts_at', '<', $date->copy()->addDay()->utc())
            ->orderBy('starts_at')->get();

        $staffIds = collect($settings['staff_ids'])->merge($appointments->pluck('staff_id')->filter())->unique()->values();
        $staff = User::whereIn('id', $staffIds)->get(['id', 'first_name', 'last_name'])
            ->sortBy(fn ($u) => array_search($u->id, $settings['staff_ids'], true) === false ? 999 : array_search($u->id, $settings['staff_ids'], true))->values();

        $holding = $appointments->whereIn('status', Appointment::HOLDING);
        return response()->json(['success' => true, 'data' => [
            'date'         => $date->toDateString(),
            'opens'        => $settings['opens'],
            'closes'       => $settings['closes'],
            'staff'        => $staff,
            'appointments' => $appointments,
            'summary'      => [
                'bookings'  => $holding->count(),
                'completed' => $appointments->where('status', 'completed')->count(),
                'no_show'   => $appointments->where('status', 'no_show')->count(),
                'expected'  => round((float) $holding->sum('price'), 2),
            ],
        ]]);
    }

    /** Take payment: the service (and any products sold with it) becomes a completed sale. */
    public function checkout(Request $request, string $id): JsonResponse
    {
        $appointment = Appointment::findOrFail($id);
        $business = app('current_business');
        $data = $request->validate([
            'price'                => 'nullable|numeric|min:0',
            'discount'             => 'nullable|numeric|min:0',
            'items'                => 'nullable|array|max:30',
            'items.*.product_id'   => ['required', Rule::exists('products', 'id')->where('business_id', $business->id)],
            'items.*.quantity'     => 'required|numeric|gt:0',
            'items.*.unit_price'   => 'nullable|numeric|min:0',
            'coupon_code'          => 'nullable|string|max:40',
            'loyalty_points'       => 'nullable|numeric|min:0',
            'payments'             => 'array',
            'payments.*.amount'    => 'required|numeric|gt:0',
            'payments.*.method'    => 'required|in:cash,card,bank,mobile,other',
            'payments.*.reference' => 'nullable|string|max:255',
            'method'               => 'nullable|in:cash,card,bank,mobile,other',
        ]);
        if (in_array($appointment->status, ['completed', 'cancelled', 'no_show'], true)) {
            throw ValidationException::withMessages(['status' => ["This booking is {$appointment->status}."]]);
        }

        $order = DB::transaction(function () use ($appointment, $data, $business) {
            $price = (float) ($data['price'] ?? $appointment->price);
            $order = app(SalesService::class)->create($business, [
                'channel'        => 'pos',
                'customer_id'    => $appointment->customer_id,
                'branch_id'      => $appointment->branch_id,
                'notes'          => 'Appointment with ' . ($appointment->staff?->first_name ?? 'staff') . ' on ' . $appointment->starts_at->copy()->setTimezone($business->timezone ?: 'UTC')->format('j M, g:i A'),
                'discount'       => $data['discount'] ?? 0,
                'coupon_code'    => $data['coupon_code'] ?? null,
                'loyalty_points' => $data['loyalty_points'] ?? 0,
                'complete'       => true,
                'payments'       => $data['payments'] ?? [],
                'items'          => [['product_id' => $appointment->product_id, 'quantity' => 1, 'unit_price' => $price], ...($data['items'] ?? [])],
            ]);
            if (!empty($data['method']) && empty($data['payments']) && (float) $order->total > 0) {
                app(SalesService::class)->addPayment($order, (float) $order->total, $data['method']);
                $data['payments'] = [['amount' => (float) $order->total]];
            }
            $paid = (float) collect($data['payments'] ?? [])->sum('amount');
            if (!$appointment->customer_id && $paid + 0.004 < (float) $order->total) {
                throw ValidationException::withMessages(['payments' => [sprintf('The total is %s; %s is not enough. Pick a customer to put the rest on their account.',
                    number_format((float) $order->total, 2), number_format($paid, 2))]]);
            }
            $appointment->update(['status' => 'completed', 'order_id' => $order->id, 'price' => $price]);
            return $order;
        });
        $this->audit->record('create', 'pos', $order->id, null, ['number' => $order->number, 'total' => $order->total, 'appointment' => $appointment->id]);

        return response()->json(['success' => true, 'message' => 'Paid. Visit complete.', 'data' => ['order' => $order, 'appointment' => $this->present($appointment->fresh($this->with))]]);
    }

    public function settings(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->settingsOf(app('current_business'))]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'opens'       => 'required|date_format:H:i',
            'closes'      => 'required|date_format:H:i|after:opens',
            'staff_ids'   => 'array|max:50',
            'staff_ids.*' => [BusinessScope::member()],
        ]);
        $business = app('current_business');
        $settings = $business->settings ?? [];
        $settings['appointments'] = ['opens' => $data['opens'], 'closes' => $data['closes'], 'staff_ids' => array_values(array_map('intval', $data['staff_ids'] ?? []))];
        $business->update(['settings' => $settings]);
        $this->audit->record('update', 'appointments', $business->id, null, $settings['appointments']);

        return response()->json(['success' => true, 'message' => 'Booking settings saved.', 'data' => $this->settingsOf($business->fresh())]);
    }

    /** Opening hours and who takes bookings (everyone on the team until the owner picks). */
    private function settingsOf(Business $business): array
    {
        $s = (array) (($business->settings ?? [])['appointments'] ?? []);
        $staff = $s['staff_ids'] ?? [];
        if (!$staff) {
            $ids = \App\Models\UserRole::where('business_id', $business->id)->pluck('user_id')->push($business->owner_id)->filter()->unique();
            $staff = User::whereIn('id', $ids)->where('status', 'active')->orderBy('first_name')->pluck('id')->all();
        }
        return ['opens' => $s['opens'] ?? '09:00', 'closes' => $s['closes'] ?? '20:00', 'staff_ids' => array_values(array_map('intval', $staff)), 'picked' => !empty($s['staff_ids'])];
    }
}
