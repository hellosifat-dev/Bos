<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Restaurant: tables, open tabs with their dishes and a kitchen queue.
 * Services: appointments with a staff member, paid at the till.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $t) {
            $t->unsignedSmallInteger('duration_minutes')->nullable()->after('type'); // services: how long a booking takes
            $t->json('options')->nullable()->after('duration_minutes');              // menu add-ons: [{name, price}]
        });

        Schema::create('dining_tables', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->string('name', 40);
            $t->string('area', 40)->nullable();                  // Main hall, Rooftop, Family room
            $t->unsignedTinyInteger('seats')->default(4);
            $t->unsignedSmallInteger('position')->default(0);
            $t->boolean('active')->default(true);
            $t->timestamps();
            $t->unique(['business_id', 'name']);
        });

        Schema::create('dine_tabs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('table_id')->nullable()->constrained('dining_tables')->nullOnDelete(); // none: takeaway
            $t->unsignedInteger('sequence');
            $t->string('number', 20);
            $t->string('status', 10)->default('open');           // open | closed | cancelled
            $t->unsignedTinyInteger('guests')->default(1);
            $t->string('label', 60)->nullable();                 // takeaway name, e.g. "Rafi, pick-up 8pm"
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('waiter_id')->nullable()->constrained('users')->nullOnDelete();
            $t->text('notes')->nullable();
            $t->timestamp('opened_at')->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->timestamps();
            $t->unique(['business_id', 'sequence']);
            $t->index(['business_id', 'status']);
        });

        Schema::create('dine_tab_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tab_id')->constrained('dine_tabs')->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->string('name');
            $t->decimal('quantity', 10, 3);
            $t->decimal('unit_price', 14, 2);                    // menu price plus chosen add-ons
            $t->json('options')->nullable();                     // chosen add-ons: [{name, price}]
            $t->string('note', 160)->nullable();                 // "no onion, extra spicy"
            $t->string('status', 10)->default('new');            // new | sent | preparing | ready | served | void
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete(); // the bill that paid it
            $t->timestamp('sent_at')->nullable();
            $t->timestamp('ready_at')->nullable();
            $t->timestamp('served_at')->nullable();
            $t->timestamps();
            $t->index(['tab_id', 'status']);
        });

        Schema::create('appointments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->string('contact_name', 120)->nullable();
            $t->string('contact_phone', 40)->nullable();
            $t->foreignId('staff_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete(); // the service
            $t->timestamp('starts_at');
            $t->timestamp('ends_at');
            $t->string('status', 12)->default('booked');         // booked | confirmed | arrived | completed | no_show | cancelled
            $t->decimal('price', 14, 2)->default(0);
            $t->text('notes')->nullable();
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['business_id', 'starts_at']);
            $t->index(['staff_id', 'starts_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointments');
        Schema::dropIfExists('dine_tab_items');
        Schema::dropIfExists('dine_tabs');
        Schema::dropIfExists('dining_tables');
        Schema::table('products', function (Blueprint $t) {
            $t->dropColumn(['duration_minutes', 'options']);
        });
    }
};
