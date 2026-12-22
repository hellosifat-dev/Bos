<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

class RoleSeeder extends Seeder
{
    public function run(): void
    {
        $systemRoles = [
            [
                'name'        => 'Super Administrator',
                'slug'        => 'super_admin',
                'description' => 'Platform-level super administrator with full access.',
                'scope'       => 'global',
                'is_system'   => true,
                'permissions' => '*', // all
            ],
            [
                'name'        => 'Business Owner',
                'slug'        => 'business_owner',
                'description' => 'Owner of the business with full access to their business.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => '*',
            ],
            [
                'name'        => 'Business Administrator',
                'slug'        => 'business_admin',
                'description' => 'Administrator of the business.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => '*',
            ],
            [
                'name'        => 'Branch Manager',
                'slug'        => 'branch_manager',
                'description' => 'Manages a specific branch.',
                'scope'       => 'branch',
                'is_system'   => true,
                'permissions' => [
                    'products.view', 'products.edit', 'products.export', 'categories.view', 'brands.view', 'warehouses.view',
                    'inventory.view', 'inventory.create', 'inventory.edit', 'inventory.adjust', 'inventory.transfer',
                    'orders.view', 'orders.create', 'orders.edit', 'orders.cancel', 'orders.refund', 'orders.export',
                    'payments.view', 'payments.create', 'pos.view', 'pos.create', 'pos.refund',
                    'sales.view', 'sales.create', 'sales.edit', 'sales.export',
                    'customers.view', 'customers.create', 'customers.edit', 'customers.export',
                    'employees.view', 'attendance.view', 'attendance.create', 'attendance.edit',
                    'leave.view', 'leave.approve', 'leave.reject',
                    'reports.view', 'reports.export',
                    'expenses.view', 'expenses.create', 'expenses.approve',
                    'tables.*', 'kitchen.*', 'appointments.*',
                    'delivery.*', 'price_lists.view', 'manufacturing.view',
                ],
            ],
            [
                'name'        => 'Sales Manager',
                'slug'        => 'sales_manager',
                'description' => 'Manages sales operations.',
                'scope'       => 'branch',
                'is_system'   => true,
                'permissions' => [
                    'products.view', 'products.export', 'categories.view', 'brands.view',
                    'orders.view', 'orders.create', 'orders.edit', 'orders.cancel', 'orders.refund', 'orders.export',
                    'pos.view', 'pos.create', 'pos.refund',
                    'sales.view', 'sales.create', 'sales.edit', 'sales.export',
                    'customers.view', 'customers.create', 'customers.edit',
                    'payments.view', 'payments.create',
                    'reports.view', 'reports.export',
                    'crm.*', 'quotations.*', 'commission.view', 'marketing.view', 'loyalty.view',
                    'price_lists.*', 'delivery.view', 'delivery.create',
                ],
            ],
            [
                'name'        => 'Sales Staff',
                'slug'        => 'sales_staff',
                'description' => 'Regular sales staff.',
                'scope'       => 'branch',
                'is_system'   => true,
                'permissions' => [
                    'products.view',
                    'orders.view', 'orders.create', 'orders.edit',
                    'sales.view', 'sales.create',
                    'customers.view', 'customers.create',
                    'payments.view', 'payments.create',
                    'price_lists.view', 'delivery.view', 'delivery.create',
                ],
            ],
            [
                'name'        => 'Cashier',
                'slug'        => 'cashier',
                'description' => 'POS cashier.',
                'scope'       => 'branch',
                'is_system'   => true,
                'permissions' => [
                    'products.view',
                    'pos.view', 'pos.create', 'pos.refund',
                    'customers.view', 'customers.create',
                    'payments.view', 'payments.create',
                ],
            ],
            [
                'name'        => 'Inventory Manager',
                'slug'        => 'inventory_manager',
                'description' => 'Manages inventory and stock.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => [
                    'products.view', 'products.create', 'products.edit', 'products.delete', 'products.import', 'products.export',
                    'categories.view', 'categories.create', 'categories.edit', 'categories.delete',
                    'brands.view', 'brands.create', 'brands.edit', 'brands.delete',
                    'inventory.view', 'inventory.create', 'inventory.edit', 'inventory.adjust', 'inventory.transfer', 'inventory.export',
                    'warehouses.view', 'warehouses.create', 'warehouses.edit', 'warehouses.delete', 'warehouses.manage',
                    'suppliers.view', 'suppliers.create', 'suppliers.edit',
                    'purchasing.view', 'purchasing.create', 'purchasing.edit', 'purchasing.receive', 'purchasing.export',
                    'reports.view', 'reports.export',
                    'manufacturing.view', 'delivery.view',
                ],
            ],
            [
                'name'        => 'HR Manager',
                'slug'        => 'hr_manager',
                'description' => 'Manages human resources.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => [
                    'employees.view', 'employees.create', 'employees.edit', 'employees.export',
                    'attendance.view', 'attendance.create', 'attendance.edit', 'attendance.approve', 'attendance.export',
                    'shifts.view', 'shifts.create', 'shifts.edit', 'shifts.manage',
                    'leave.view', 'leave.create', 'leave.edit', 'leave.approve', 'leave.reject', 'leave.export',
                    'salary.view', 'salary.create', 'salary.edit', 'salary.manage',
                    'payroll.view', 'payroll.create', 'payroll.edit', 'payroll.delete', 'payroll.approve', 'payroll.export',
                    'commission.view', 'commission.create', 'commission.manage',
                    'notices.*', 'calendar.*', 'documents.view', 'documents.create', 'shifts.delete', 'assets.view',
                    'reports.view', 'reports.export',
                ],
            ],
            [
                'name'        => 'Accountant',
                'slug'        => 'accountant',
                'description' => 'Manages financial records.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => [
                    'accounting.view', 'accounting.create', 'accounting.edit', 'accounting.export',
                    'expenses.view', 'expenses.create', 'expenses.edit', 'expenses.approve', 'expenses.export',
                    'payments.view', 'payments.export',
                    'payroll.view', 'payroll.approve', 'payroll.export',
                    'suppliers.view', 'purchasing.view', 'purchasing.create', 'purchasing.pay', 'purchasing.export',
                    'reports.view', 'reports.export', 'reports.print',
                    'analytics.view', 'assets.view', 'assets.manage', 'documents.view',
                ],
            ],
            // Job roles: each gets every tool of its area.
            [
                'name'        => 'Purchase Manager',
                'slug'        => 'purchase_manager',
                'description' => 'Buys stock: suppliers, purchase orders, receiving and supplier bills.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['suppliers.*', 'purchasing.*', 'products.view', 'categories.view', 'brands.view', 'inventory.view', 'warehouses.view', 'expenses.view', 'expenses.create', 'reports.view', 'reports.export'],
            ],
            [
                'name'        => 'Store Keeper',
                'slug'        => 'store_keeper',
                'description' => 'Runs the warehouse: receives goods, counts and moves stock.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['inventory.*', 'warehouses.view', 'warehouses.manage', 'products.view', 'categories.view', 'suppliers.view', 'purchasing.view', 'purchasing.receive', 'reports.view', 'delivery.view', 'delivery.create', 'delivery.edit', 'delivery.manage', 'manufacturing.view'],
            ],
            [
                'name'        => 'Marketing Manager',
                'slug'        => 'marketing_manager',
                'description' => 'Runs marketing: campaigns, segments, coupons, loyalty and the website.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['marketing.*', 'loyalty.*', 'website.*', 'cms.*', 'customers.view', 'customers.export', 'crm.view', 'crm.create', 'crm.edit', 'products.view', 'pos.view', 'analytics.view', 'reports.view', 'reports.export'],
            ],
            [
                'name'        => 'CRM / Sales Executive',
                'slug'        => 'sales_executive',
                'description' => 'Works leads and deals, quotes customers and books orders.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['crm.*', 'quotations.*', 'customers.*', 'orders.view', 'orders.create', 'orders.edit', 'orders.print', 'sales.view', 'sales.create', 'products.view', 'pos.view', 'payments.view', 'payments.create', 'loyalty.view', 'commission.view', 'reports.view'],
            ],
            [
                'name'        => 'Project Manager',
                'slug'        => 'project_manager',
                'description' => 'Plans projects and tasks and follows the team\'s work.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['projects.*', 'tasks.*', 'calendar.view', 'calendar.create', 'calendar.edit', 'notices.view', 'documents.view', 'documents.create', 'customers.view', 'employees.view', 'attendance.view', 'leave.view', 'expenses.view', 'expenses.create', 'reports.view', 'reports.export'],
            ],
            [
                'name'        => 'Office Admin',
                'slug'        => 'office_admin',
                'description' => 'Keeps the office running: attendance, leave, notices, assets and documents.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['notices.*', 'calendar.*', 'documents.*', 'assets.*', 'shifts.*', 'employees.view', 'employees.create', 'employees.edit', 'attendance.*', 'leave.view', 'leave.create', 'tasks.view', 'tasks.create', 'expenses.view', 'expenses.create', 'branches.view', 'settings.view', 'reports.view'],
            ],
            [
                'name'        => 'Support Agent',
                'slug'        => 'support_agent',
                'description' => 'Answers customer tickets and staff requests, and follows up orders.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['support.view', 'support.create', 'support.edit', 'support.export', 'customers.view', 'customers.edit', 'orders.view', 'returns.view', 'returns.create'],
            ],
            [
                'name'        => 'Support Manager',
                'slug'        => 'support_manager',
                'description' => 'Runs the support desk: categories, answer-by times, the team\'s queue and reports.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['support.*', 'customers.view', 'customers.edit', 'orders.view', 'returns.view', 'returns.create', 'returns.approve', 'reports.view'],
            ],
            [
                'name'        => 'Production Manager',
                'slug'        => 'production_manager',
                'description' => 'Plans production: materials, bills of materials and production runs.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['manufacturing.*', 'products.view', 'products.create', 'products.edit', 'categories.view', 'inventory.view', 'inventory.adjust', 'inventory.transfer', 'warehouses.view', 'suppliers.view', 'purchasing.view', 'purchasing.create', 'reports.view', 'reports.export'],
            ],
            [
                'name'        => 'Delivery Driver',
                'slug'        => 'delivery_driver',
                'description' => 'Takes goods to customers, marks them delivered and hands in the cash collected.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['delivery.view', 'delivery.edit', 'customers.view', 'orders.view'],
            ],
            [
                'name'        => 'Kitchen Staff',
                'slug'        => 'kitchen_staff',
                'description' => 'Sees kitchen orders and marks them ready.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['kitchen.*', 'tables.view', 'products.view'],
            ],
            [
                'name'        => 'Receptionist',
                'slug'        => 'receptionist',
                'description' => 'Greets customers, books appointments and takes payments at the front desk.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['appointments.view', 'appointments.create', 'appointments.edit', 'appointments.delete', 'appointments.pay', 'customers.view', 'customers.create', 'customers.edit', 'pos.view', 'pos.create', 'orders.view', 'payments.view', 'payments.create'],
            ],
            [
                'name'        => 'Waiter',
                'slug'        => 'waiter',
                'description' => 'Seats guests, takes orders at the table, sends them to the kitchen and takes payment.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['tables.view', 'tables.create', 'tables.edit', 'tables.pay', 'kitchen.view', 'customers.view', 'customers.create', 'products.view', 'pos.view'],
            ],
            [
                'name'        => 'Service Staff',
                'slug'        => 'service_staff',
                'description' => 'Stylist, therapist or technician: sees bookings and marks visits.',
                'scope'       => 'business',
                'is_system'   => true,
                'permissions' => ['appointments.view', 'appointments.edit', 'customers.view'],
            ],
            [
                'name'        => 'Employee',
                'slug'        => 'employee',
                'description' => 'Regular employee.',
                'scope'       => 'own',
                'is_system'   => true,
                'permissions' => [
                    'attendance.view', 'attendance.create',
                    'leave.view', 'leave.create',
                    'projects.view', 'tasks.view', 'tasks.create', 'tasks.edit',
                    'notices.view', 'calendar.view', 'calendar.create', 'documents.view',
                ],
            ],
        ];

        $allPermissions = Permission::pluck('id', 'slug')->toArray();

        // "module.*" stands for every permission of that module.
        $expand = fn (array $slugs) => collect($slugs)->flatMap(fn ($s) => str_ends_with($s, '.*')
            ? collect(array_keys($allPermissions))->filter(fn ($p) => str_starts_with($p, substr($s, 0, -1)))
            : [$s])->unique()->values()->all();

        foreach ($systemRoles as $roleData) {
            $permSlugs = $roleData['permissions'];
            unset($roleData['permissions']);

            $role = Role::updateOrCreate(
                ['slug' => $roleData['slug'], 'is_system' => true],
                array_merge($roleData, ['business_id' => null, 'tenant_id' => null])
            );

            if ($permSlugs === '*') {
                $role->permissions()->sync(array_values($allPermissions));
            } else {
                $ids = collect($expand($permSlugs))
                    ->map(fn($s) => $allPermissions[$s] ?? null)
                    ->filter()
                    ->values()
                    ->toArray();
                $role->permissions()->sync($ids);
            }
        }

        $this->command->info('System roles seeded: ' . count($systemRoles));
    }
}
