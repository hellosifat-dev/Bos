<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CRM (leads, deals, follow-ups), quotations, credit sales, coupons, loyalty,
 * customer segments, campaigns and sales commission.
 */
return new class extends Migration
{
    public function up(): void
    {
        $scoped = function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
        };

        Schema::table('customers', function (Blueprint $t) {
            $t->string('customer_group', 64)->nullable()->after('tax_number');
            $t->decimal('credit_limit', 14, 2)->nullable()->after('customer_group');
            $t->unsignedSmallInteger('payment_terms_days')->default(0)->after('credit_limit');
            $t->decimal('loyalty_points', 14, 2)->default(0)->after('payment_terms_days');
            $t->date('birthday')->nullable()->after('loyalty_points');
        });

        Schema::create('coupons', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('code', 40);
            $t->string('description')->nullable();
            $t->string('type', 10)->default('percent');          // percent | fixed
            $t->decimal('value', 14, 2);
            $t->decimal('min_order', 14, 2)->default(0);
            $t->decimal('max_discount', 14, 2)->nullable();
            $t->unsignedInteger('max_uses')->nullable();
            $t->unsignedInteger('used_count')->default(0);
            $t->date('starts_at')->nullable();
            $t->date('ends_at')->nullable();
            $t->string('status', 10)->default('active');
            $t->timestamps();
            $t->unique(['business_id', 'code']);
        });

        Schema::table('orders', function (Blueprint $t) {
            $t->date('due_date')->nullable()->after('notes');
            $t->foreignId('coupon_id')->nullable()->after('due_date')->constrained()->nullOnDelete();
            $t->decimal('coupon_discount', 14, 2)->default(0)->after('coupon_id');
            $t->decimal('loyalty_points_used', 14, 2)->default(0)->after('coupon_discount');
            $t->decimal('loyalty_discount', 14, 2)->default(0)->after('loyalty_points_used');
            $t->decimal('loyalty_points_earned', 14, 2)->default(0)->after('loyalty_discount');
        });

        Schema::create('pipeline_stages', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->unsignedSmallInteger('position')->default(0);
            $t->unsignedTinyInteger('probability')->default(0);
            $t->string('kind', 10)->default('open');              // open | won | lost
            $t->timestamps();
        });

        Schema::create('leads', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->string('company')->nullable();
            $t->string('email')->nullable();
            $t->string('phone', 50)->nullable();
            $t->string('source', 40)->nullable();
            $t->string('status', 20)->default('new');            // new | contacted | qualified | lost | converted
            $t->decimal('estimated_value', 14, 2)->nullable();
            $t->foreignId('owner_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->text('notes')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['business_id', 'status']);
        });

        Schema::create('deals', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('title');
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('lead_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('stage_id')->constrained('pipeline_stages');
            $t->decimal('value', 14, 2)->default(0);
            $t->date('expected_close')->nullable();
            $t->foreignId('owner_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('status', 10)->default('open');            // open | won | lost
            $t->string('lost_reason')->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->text('notes')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['business_id', 'status']);
        });

        Schema::create('activities', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->nullableMorphs('subject');                        // lead, deal or customer
            $t->string('type', 20)->default('call');              // call | meeting | email | task | note
            $t->string('title');
            $t->text('notes')->nullable();
            $t->timestamp('due_at')->nullable();
            $t->timestamp('done_at')->nullable();
            $t->foreignId('assigned_to')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['business_id', 'assigned_to', 'done_at']);
        });

        Schema::create('quotations', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->unsignedInteger('sequence');
            $t->string('number', 32);
            $t->foreignId('customer_id')->constrained();
            $t->foreignId('deal_id')->nullable()->constrained()->nullOnDelete();
            $t->string('status', 12)->default('draft');           // draft | sent | accepted | declined | converted
            $t->date('quote_date');
            $t->date('valid_until')->nullable();
            $t->decimal('subtotal', 14, 2)->default(0);
            $t->decimal('discount_total', 14, 2)->default(0);
            $t->decimal('tax_total', 14, 2)->default(0);
            $t->decimal('total', 14, 2)->default(0);
            $t->decimal('discount', 14, 2)->default(0);           // order-level discount as typed
            $t->text('notes')->nullable();
            $t->text('terms')->nullable();
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['business_id', 'number']);
        });

        Schema::create('quotation_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('quotation_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
            $t->string('name');
            $t->string('sku', 64)->nullable();
            $t->decimal('quantity', 14, 3);
            $t->decimal('unit_price', 14, 2);
            $t->decimal('discount', 14, 2)->default(0);
            $t->decimal('tax_rate', 5, 2)->default(0);
            $t->decimal('tax_amount', 14, 2)->default(0);
            $t->decimal('line_total', 14, 2);
            $t->timestamps();
        });

        Schema::create('loyalty_transactions', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->string('type', 10);                               // earn | redeem | reverse | adjust
            $t->decimal('points', 14, 2);                         // signed
            $t->string('note')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('segments', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->string('description')->nullable();
            $t->json('filters');
            $t->timestamps();
        });

        Schema::create('campaigns', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->string('channel', 12)->default('sms');            // sms | email | social | other
            $t->foreignId('segment_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('coupon_id')->nullable()->constrained()->nullOnDelete();
            $t->text('message')->nullable();
            $t->string('status', 10)->default('draft');           // draft | sent
            $t->unsignedInteger('audience_count')->default(0);
            $t->timestamp('sent_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('commission_rules', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $t->decimal('rate', 5, 2);                            // percent of the sale
            $t->decimal('min_sale', 14, 2)->default(0);
            $t->boolean('active')->default(true);
            $t->timestamps();
            $t->unique(['business_id', 'employee_id']);
        });

        Schema::create('commission_entries', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->decimal('base', 14, 2);
            $t->decimal('rate', 5, 2);
            $t->decimal('amount', 14, 2);                         // negative for returns
            $t->string('note')->nullable();
            $t->foreignId('payroll_run_id')->nullable()->constrained()->nullOnDelete();
            $t->timestamps();
            $t->index(['business_id', 'employee_id', 'payroll_run_id']);
        });

        Schema::table('payslips', function (Blueprint $t) {
            $t->decimal('commission', 14, 2)->default(0)->after('bonus');
        });
    }

    public function down(): void
    {
        Schema::table('payslips', fn (Blueprint $t) => $t->dropColumn('commission'));
        foreach (['commission_entries', 'commission_rules', 'campaigns', 'segments', 'loyalty_transactions', 'quotation_items', 'quotations', 'activities', 'deals', 'leads', 'pipeline_stages'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('orders', function (Blueprint $t) {
            $t->dropConstrainedForeignId('coupon_id');
            $t->dropColumn(['due_date', 'coupon_discount', 'loyalty_points_used', 'loyalty_discount', 'loyalty_points_earned']);
        });
        Schema::dropIfExists('coupons');
        Schema::table('customers', fn (Blueprint $t) => $t->dropColumn(['customer_group', 'credit_limit', 'payment_terms_days', 'loyalty_points', 'birthday']));
    }
};
