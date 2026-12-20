<?php

return [

    // Allow sales/adjustments to drive stock below zero.
    'allow_negative_stock' => env('BOS_ALLOW_NEGATIVE_STOCK', false),

    // First owner account, created automatically when no user with this email exists
    // (on db:seed, bos:setup, or the first login attempt). Handy on hosts without a shell.
    'owner' => [
        'email'    => env('BOS_OWNER_EMAIL'),
        'password' => env('BOS_OWNER_PASSWORD'),
        'name'     => env('BOS_OWNER_NAME', 'Owner'),
    ],

    // Public demo: shared sign-in shown on the login page, data reset daily by bos:demo.
    'demo' => [
        'enabled'  => (bool) env('BOS_DEMO', false),
        'email'    => env('BOS_DEMO_EMAIL', 'demo@bos.sifat.codes'),
        'password' => env('BOS_DEMO_PASSWORD', 'try-bos-demo'),
    ],

    // When false, sign-ups are active immediately (no emailed code). Use until SMTP is configured.
    'require_email_verification' => (bool) env('BOS_REQUIRE_EMAIL_VERIFICATION', true),

    // Default weekend (Carbon dayOfWeek: 0 = Sunday … 6 = Saturday). Override per business via settings.weekend_days.
    'weekend_days' => [0, 6],


    /*
    |--------------------------------------------------------------------------
    | BOS Platform Configuration
    |--------------------------------------------------------------------------
    */

    'name'    => env('BOS_PLATFORM_NAME', 'Business Operating System'),
    'version' => '1.0.0',

    /*
    |--------------------------------------------------------------------------
    | Subscription Plans
    |--------------------------------------------------------------------------
    | Keys match tenants.plan. These limits are copied onto the tenant when it
    | is created or changes plan, and enforced when businesses, branches and
    | users are added. -1 means unlimited.
    */
    'plans' => [
        'free'         => ['name' => 'Free',         'max_businesses' => 1,  'max_branches_per_business' => 3,  'max_users' => 10],
        'starter'      => ['name' => 'Starter',      'max_businesses' => 3,  'max_branches_per_business' => 5,  'max_users' => 25],
        'professional' => ['name' => 'Professional', 'max_businesses' => 10, 'max_branches_per_business' => 15, 'max_users' => 100],
        'enterprise'   => ['name' => 'Enterprise',   'max_businesses' => -1, 'max_branches_per_business' => -1, 'max_users' => -1],
    ],

    /*
    |--------------------------------------------------------------------------
    | Feature Flags (default state)
    |--------------------------------------------------------------------------
    */
    'features' => [
        'products'       => true,
        'inventory'      => true,
        'orders'         => true,
        'customers'      => true,
        'pos'            => true,
        'website'        => true,
        'cms'            => true,
        'employees'      => true,
        'payroll'        => true,
        'expenses'       => true,
        'accounting'     => true,
        'reports'        => true,
        'analytics'      => false,
        'marketing'      => false,
        'loyalty'        => false,
        'crm'            => false,
        'b2b'            => false,
        'wholesale'      => false,
        'manufacturing'  => false,
        'restaurant'     => false,
        'service'        => false,
        'subscription'   => false,
        'support'        => false,
        'integrations'   => false,
        'api_access'     => false,
        'white_label'    => false,
        'mobile_app'     => false,
    ],

    /*
    |--------------------------------------------------------------------------
    | Business Types
    |--------------------------------------------------------------------------
    */
    'business_types' => [
        'retail'        => 'Retail Shop',
        'ecommerce'     => 'E-commerce Business',
        'wholesale'     => 'Wholesale & Distribution',
        'b2b'           => 'B2B Business',
        'restaurant'    => 'Restaurant & Cafe',
        'service'       => 'Service Company',
        'manufacturing' => 'Manufacturing Business',
        'corporate'     => 'Corporate Organization',
        'multi_branch'  => 'Multi-Branch Business',
        'subscription'  => 'Subscription-based Business',
        'other'         => 'Other',
    ],

    /*
    |--------------------------------------------------------------------------
    | Business Setup Steps
    |--------------------------------------------------------------------------
    */
    'setup_steps' => [
        'business_info', 'business_type', 'branding', 'currency_language',
        'tax', 'branch', 'warehouse', 'employees', 'payment',
        'delivery', 'products', 'website',
    ],

    /*
    |--------------------------------------------------------------------------
    | One-time codes
    |--------------------------------------------------------------------------
    | Codes are stored hashed. max_attempts applies per code; lockout_attempts
    | counts failures across all codes of one type in the last hour, so asking
    | for a new code does not reset the guess budget.
    */
    'otp' => [
        'expires_in'       => (int) env('BOS_OTP_EXPIRES_IN', 10), // minutes
        'max_attempts'     => 5,
        'lockout_attempts' => 10,
    ],

];