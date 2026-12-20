<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\Order;
use App\Models\Product;
use App\Services\AppRegistry;
use App\Support\BusinessScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Search across the business (Ctrl+K). Only what the user may see is searched. */
class SearchController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < 2) {
            return response()->json(['success' => true, 'data' => []]);
        }

        $user = $request->user();
        $business = app('current_business');
        $apps = app(AppRegistry::class);
        $like = '%' . mb_strtolower(str_replace(['%', '_'], ['\%', '\_'], $q)) . '%';
        $can = fn (string $module) => $apps->moduleEnabled($business, $module) && BusinessScope::can($user, "{$module}.view");
        $match = fn ($query, array $cols) => $query->where(function ($w) use ($cols, $like) {
            foreach ($cols as $c) {
                $w->orWhereRaw("LOWER({$c}) LIKE ?", [$like]);
            }
        });
        $out = [];

        if ($can('customers')) {
            foreach ($match(Customer::query(), ['name', 'email', 'phone'])->limit(5)->get() as $c) {
                $out[] = ['type' => 'Customer', 'title' => $c->name, 'subtitle' => $c->phone ?: $c->email, 'link' => "/app/customers/{$c->id}"];
            }
        }
        if ($can('products')) {
            foreach ($match(Product::query(), ['name', 'sku', 'barcode'])->limit(5)->get() as $p) {
                $out[] = ['type' => 'Product', 'title' => $p->name, 'subtitle' => $p->sku, 'link' => '/app/products?search=' . urlencode($p->name)];
            }
        }
        if ($can('orders')) {
            foreach ($match(Order::query(), ['number'])->latest()->limit(5)->get() as $o) {
                $out[] = ['type' => 'Order', 'title' => $o->number, 'subtitle' => number_format((float) $o->total, 2) . ' · ' . $o->status, 'link' => "/app/orders/{$o->id}"];
            }
        }
        if ($can('crm')) {
            foreach ($match(\App\Models\Lead::query(), ['name', 'company', 'phone', 'email'])->limit(5)->get() as $l) {
                $out[] = ['type' => 'Lead', 'title' => $l->name, 'subtitle' => $l->company ?: $l->phone, 'link' => '/app/crm/leads?search=' . urlencode($l->name)];
            }
            foreach ($match(\App\Models\Deal::query(), ['title'])->limit(5)->get() as $d) {
                $out[] = ['type' => 'Deal', 'title' => $d->title, 'subtitle' => number_format((float) $d->value, 2) . ' · ' . $d->status, 'link' => "/app/crm/deals/{$d->id}"];
            }
        }
        if ($can('quotations')) {
            foreach ($match(\App\Models\Quotation::query(), ['number'])->latest()->limit(5)->get() as $q) {
                $out[] = ['type' => 'Quotation', 'title' => $q->number, 'subtitle' => number_format((float) $q->total, 2) . ' · ' . $q->status, 'link' => "/app/quotations/{$q->id}"];
            }
        }
        if ($can('suppliers')) {
            foreach ($match(\App\Models\Supplier::query(), ['name', 'code', 'phone', 'email'])->limit(5)->get() as $s) {
                $out[] = ['type' => 'Supplier', 'title' => $s->name, 'subtitle' => $s->phone ?: $s->email, 'link' => "/app/suppliers/{$s->id}"];
            }
        }
        if ($can('purchasing')) {
            foreach ($match(\App\Models\PurchaseOrder::query(), ['number'])->latest()->limit(5)->get() as $o) {
                $out[] = ['type' => 'Purchase order', 'title' => $o->number, 'subtitle' => number_format((float) $o->total, 2) . ' · ' . $o->status, 'link' => "/app/purchase-orders/{$o->id}"];
            }
        }
        if ($can('employees')) {
            foreach ($match(Employee::query(), ['name', 'employee_code', 'email', 'phone'])->limit(5)->get() as $e) {
                $out[] = ['type' => 'Employee', 'title' => $e->name, 'subtitle' => $e->employee_code, 'link' => '/app/employees?search=' . urlencode($e->name)];
            }
        }

        if ($can('projects')) {
            $projects = app(ProjectController::class)->visible($request);
            foreach ($match($projects, ['projects.name', 'projects.code'])->limit(5)->get() as $p) {
                $out[] = ['type' => 'Project', 'title' => $p->name, 'subtitle' => str_replace('_', ' ', $p->status), 'link' => "/app/projects/{$p->id}"];
            }
        }
        if ($can('tasks')) {
            $tasks = app(TaskController::class)->visibleQuery($request);
            foreach ($match($tasks, ['tasks.title'])->latest('tasks.id')->limit(5)->get() as $t) {
                $out[] = ['type' => 'Task', 'title' => $t->title, 'subtitle' => $t->project?->name ?? $t->status, 'link' => "/app/tasks/{$t->id}"];
            }
        }
        if ($can('support')) {
            foreach ($match(\App\Models\Ticket::query(), ['number', 'subject', 'contact_name', 'contact_phone'])->latest('id')->limit(5)->get() as $t) {
                $out[] = ['type' => 'Ticket', 'title' => "{$t->number} · {$t->subject}", 'subtitle' => $t->contact_name ?: $t->status, 'link' => "/app/support/{$t->id}"];
            }
        }
        if ($can('assets')) {
            foreach ($match(\App\Models\Asset::query(), ['name', 'tag', 'serial_number'])->limit(5)->get() as $a) {
                $out[] = ['type' => 'Asset', 'title' => $a->name, 'subtitle' => $a->tag, 'link' => "/app/assets/{$a->id}"];
            }
        }

        return response()->json(['success' => true, 'data' => $out]);
    }
}
