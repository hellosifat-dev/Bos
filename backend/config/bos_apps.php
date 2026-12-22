<?php

/*
|--------------------------------------------------------------------------
| BOS apps
|--------------------------------------------------------------------------
| Every feature area is an "app" a business can switch on or off. An app owns
| one or more permission modules; when the app is off, those permissions are
| withdrawn for everyone in the business and the API answers 403.
|
| `types` lists the business types that get the app switched on by default.
| A business can have several types; it gets the union of their apps.
*/

$all = ['retail', 'ecommerce', 'wholesale', 'b2b', 'restaurant', 'service', 'manufacturing', 'pharmacy', 'corporate', 'multi_branch', 'subscription', 'other'];
$trading = array_values(array_diff($all, ['corporate']));

return [

    'types' => [
        'retail'        => 'Retail shop',
        'ecommerce'     => 'Online shop',
        'wholesale'     => 'Wholesale / distribution',
        'b2b'           => 'B2B sales',
        'restaurant'    => 'Restaurant / cafe',
        'service'       => 'Service (salon, clinic, repair)',
        'manufacturing' => 'Manufacturing',
        'pharmacy'      => 'Pharmacy / grocery',
        'corporate'     => 'Corporate office',
        'multi_branch'  => 'Multi-branch chain',
        'subscription'  => 'Subscription business',
        'other'         => 'Other',
    ],

    // Always on: the home screen, settings, users, roles, branches, audit.
    'core_modules' => ['businesses', 'branches', 'users', 'roles', 'settings', 'audit_logs', 'reports', 'analytics', 'integrations', 'webhooks'],

    'apps' => [
        'sales' => [
            'label' => 'Sales & POS', 'group' => 'Sell', 'icon' => 'shopping-cart', 'href' => '/app/pos',
            'description' => 'Point of sale, orders, returns and customer payments.',
            'modules' => ['pos', 'orders', 'customers', 'payments', 'returns'],
            'types' => $trading,
        ],
        'crm' => [
            'label' => 'CRM', 'group' => 'Sell', 'icon' => 'handshake', 'href' => '/app/crm/deals',
            'description' => 'Leads, the deal pipeline, follow-ups and quotations.',
            'modules' => ['crm', 'quotations'],
            'types' => array_values(array_diff($all, ['restaurant', 'pharmacy'])),
        ],
        'marketing' => [
            'label' => 'Marketing', 'group' => 'Sell', 'icon' => 'megaphone', 'href' => '/app/marketing/coupons',
            'description' => 'Coupons, loyalty points, customer segments and campaigns.',
            'modules' => ['marketing', 'loyalty'],
            'types' => $trading,
        ],
        'catalog' => [
            'label' => 'Products', 'group' => 'Stock', 'icon' => 'package', 'href' => '/app/products',
            'description' => 'Products, categories, brands and units.',
            'modules' => ['products', 'categories', 'brands'],
            'types' => $trading,
        ],
        'inventory' => [
            'label' => 'Inventory', 'group' => 'Stock', 'icon' => 'warehouse', 'href' => '/app/inventory',
            'description' => 'Stock levels, warehouses, adjustments and transfers.',
            'modules' => ['inventory', 'warehouses'],
            'types' => $trading,
        ],
        'purchasing' => [
            'label' => 'Purchasing', 'group' => 'Buy', 'icon' => 'truck', 'href' => '/app/purchase-orders',
            'description' => 'Suppliers, purchase orders, receiving, bills and supplier payments.',
            'modules' => ['suppliers', 'purchasing'],
            'types' => $trading,
        ],
        'hr' => [
            'label' => 'People', 'group' => 'Team', 'icon' => 'users', 'href' => '/app/employees',
            'description' => 'Employees, departments, attendance and leave.',
            'modules' => ['employees', 'attendance', 'leave', 'shifts'],
            'types' => $all,
        ],
        'payroll' => [
            'label' => 'Payroll', 'group' => 'Team', 'icon' => 'banknote', 'href' => '/app/payroll',
            'description' => 'Monthly payroll runs and payslips.',
            'modules' => ['payroll', 'salary', 'commission'],
            'types' => $all,
        ],
        'projects' => [
            'label' => 'Projects', 'group' => 'Office', 'icon' => 'folder-kanban', 'href' => '/app/projects',
            'description' => 'Projects, task boards, checklists, comments and time logs.',
            'modules' => ['projects', 'tasks'],
            'types' => array_values(array_diff($all, ['restaurant', 'pharmacy', 'retail', 'ecommerce'])),
        ],
        'office' => [
            'label' => 'Office', 'group' => 'Office', 'icon' => 'building', 'href' => '/app/notices',
            'description' => 'Notice board, shared calendar and holidays, and company documents.',
            'modules' => ['notices', 'calendar', 'documents'],
            'types' => $all,
        ],
        'assets' => [
            'label' => 'Assets', 'group' => 'Office', 'icon' => 'monitor', 'href' => '/app/assets',
            'description' => 'Office equipment: who has what, repairs and monthly depreciation.',
            'modules' => ['assets'],
            'types' => $all,
        ],
        'restaurant' => [
            'label' => 'Restaurant', 'group' => 'Sell', 'icon' => 'utensils', 'href' => '/app/floor',
            'description' => 'Floor plan with tables, tabs per table, a kitchen screen and split bills.',
            'modules' => ['tables', 'kitchen'],
            'types' => ['restaurant'],
        ],
        'appointments' => [
            'label' => 'Appointments', 'group' => 'Sell', 'icon' => 'calendar-clock', 'href' => '/app/appointments',
            'description' => 'Bookings with your staff for each service, a day view for the front desk, and payment at the till.',
            'modules' => ['appointments'],
            'types' => ['service'],
        ],
        'manufacturing' => [
            'label' => 'Production', 'group' => 'Stock', 'icon' => 'factory', 'href' => '/app/production',
            'description' => 'Bills of materials and production runs that turn materials into finished stock at true cost.',
            'modules' => ['manufacturing'],
            'types' => ['manufacturing'],
        ],
        'price_lists' => [
            'label' => 'Price lists', 'group' => 'Sell', 'icon' => 'tags', 'href' => '/app/price-lists',
            'description' => 'Wholesale prices per customer group, with quantity breaks, used by the till, orders and quotes.',
            'modules' => ['price_lists'],
            'types' => ['wholesale', 'b2b', 'manufacturing'],
        ],
        'delivery' => [
            'label' => 'Deliveries', 'group' => 'Sell', 'icon' => 'truck', 'href' => '/app/deliveries',
            'description' => 'Pack, dispatch with a driver, proof of delivery and cash collected at the door.',
            'modules' => ['delivery'],
            'types' => ['wholesale', 'b2b', 'ecommerce', 'manufacturing'],
        ],
        'support' => [
            'label' => 'Support desk', 'group' => 'Sell', 'icon' => 'life-buoy', 'href' => '/app/support',
            'description' => 'Customer tickets and staff requests, with answer-by times, replies and internal notes.',
            'modules' => ['support'],
            'types' => $all,
        ],
        'accounting' => [
            'label' => 'Accounting', 'group' => 'Money', 'icon' => 'calculator', 'href' => '/app/accounts',
            'description' => 'Chart of accounts, journal, expenses and financial reports.',
            'modules' => ['accounting', 'expenses'],
            'types' => $all,
        ],
    ],
];
