<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * - Room for hashed one-time codes.
 * - Who generated a payroll run (for the maker-checker rule).
 * - Indexes on the foreign keys PostgreSQL does not index by itself, and on
 *   the date columns the dashboard and reports filter on.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_otps', function (Blueprint $table) {
            $table->string('otp', 128)->change();
        });

        // Old plaintext codes are useless once codes are compared by hash.
        DB::table('user_otps')->where('is_used', false)->update(['is_used' => true]);

        Schema::table('payroll_runs', function (Blueprint $table) {
            $table->foreignId('created_by')->nullable()->after('notes')->constrained('users')->nullOnDelete();
        });

        Schema::table('order_items', fn (Blueprint $t) => $t->index('order_id'));
        Schema::table('payments', fn (Blueprint $t) => $t->index('order_id'));
        Schema::table('journal_lines', fn (Blueprint $t) => $t->index('journal_entry_id'));
        Schema::table('payslips', fn (Blueprint $t) => $t->index('employee_id'));
        Schema::table('stocks', fn (Blueprint $t) => $t->index('warehouse_id'));
        Schema::table('orders', function (Blueprint $t) {
            $t->index('customer_id');
            $t->index(['business_id', 'completed_at']);
        });
        Schema::table('leave_requests', fn (Blueprint $t) => $t->index(['employee_id', 'start_date']));
        Schema::table('user_roles', fn (Blueprint $t) => $t->index(['business_id', 'user_id']));
    }

    public function down(): void
    {
        Schema::table('user_roles', fn (Blueprint $t) => $t->dropIndex(['business_id', 'user_id']));
        Schema::table('leave_requests', fn (Blueprint $t) => $t->dropIndex(['employee_id', 'start_date']));
        Schema::table('orders', function (Blueprint $t) {
            $t->dropIndex(['business_id', 'completed_at']);
            $t->dropIndex(['customer_id']);
        });
        Schema::table('stocks', fn (Blueprint $t) => $t->dropIndex(['warehouse_id']));
        Schema::table('payslips', fn (Blueprint $t) => $t->dropIndex(['employee_id']));
        Schema::table('journal_lines', fn (Blueprint $t) => $t->dropIndex(['journal_entry_id']));
        Schema::table('payments', fn (Blueprint $t) => $t->dropIndex(['order_id']));
        Schema::table('order_items', fn (Blueprint $t) => $t->dropIndex(['order_id']));

        Schema::table('payroll_runs', function (Blueprint $table) {
            $table->dropConstrainedForeignId('created_by');
        });

        Schema::table('user_otps', function (Blueprint $table) {
            $table->string('otp', 10)->change();
        });
    }
};
