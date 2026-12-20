<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Manufacturing: bills of materials and production orders that turn materials into finished goods.
 * Wholesale: price lists per customer group, and deliveries from the warehouse to the customer.
 */
return new class extends Migration
{
    private array $movementTypes = ['opening', 'adjustment', 'transfer_in', 'transfer_out', 'sale', 'sale_return', 'purchase'];

    public function up(): void
    {
        Schema::table('stock_movements', function (Blueprint $t) {
            $t->enum('type', [...$this->movementTypes, 'production_in', 'production_out'])->change();
        });

        Schema::create('boms', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->cascadeOnDelete(); // what it makes
            $t->string('name', 120);
            $t->decimal('output_quantity', 12, 3)->default(1);            // one batch makes this many
            $t->decimal('extra_cost', 14, 2)->default(0);                  // labour, power, packing per batch
            $t->text('notes')->nullable();
            $t->boolean('active')->default(true);
            $t->timestamps();
            $t->index(['business_id', 'product_id']);
        });

        Schema::create('bom_lines', function (Blueprint $t) {
            $t->id();
            $t->foreignId('bom_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete(); // a material
            $t->decimal('quantity', 12, 3);                                 // per batch
            $t->string('note', 160)->nullable();
        });

        Schema::create('production_orders', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->unsignedInteger('sequence');
            $t->string('number', 20);
            $t->foreignId('bom_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->foreignId('warehouse_id')->constrained()->restrictOnDelete();
            $t->decimal('quantity', 12, 3);
            $t->decimal('produced_quantity', 12, 3)->nullable();
            $t->string('status', 12)->default('draft');                    // draft | in_progress | completed | cancelled
            $t->date('planned_for')->nullable();
            $t->decimal('extra_cost', 14, 2)->default(0);
            $t->decimal('material_cost', 14, 2)->default(0);
            $t->decimal('unit_cost', 14, 4)->default(0);
            $t->foreignId('assigned_to')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->text('notes')->nullable();
            $t->timestamp('started_at')->nullable();
            $t->timestamp('completed_at')->nullable();
            $t->timestamps();
            $t->unique(['business_id', 'sequence']);
            $t->index(['business_id', 'status']);
        });

        Schema::create('production_order_lines', function (Blueprint $t) {
            $t->id();
            $t->foreignId('production_order_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->decimal('quantity', 12, 3);          // planned
            $t->decimal('used_quantity', 12, 3)->nullable();
            $t->decimal('unit_cost', 14, 4)->default(0);
        });

        Schema::create('price_lists', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->string('name', 80);
            $t->string('customer_group', 64)->nullable();                 // customers in this group get these prices
            $t->decimal('discount_percent', 5, 2)->default(0);             // off the normal price for products not listed
            $t->boolean('active')->default(true);
            $t->text('notes')->nullable();
            $t->timestamps();
            $t->unique(['business_id', 'name']);
        });

        Schema::create('price_list_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('price_list_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->cascadeOnDelete();
            $t->decimal('min_quantity', 12, 3)->default(1);                // from this many units
            $t->decimal('price', 14, 2);
            $t->unique(['price_list_id', 'product_id', 'min_quantity']);
        });

        Schema::create('deliveries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->unsignedInteger('sequence');
            $t->string('number', 20);
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->string('contact_name', 120)->nullable();
            $t->string('phone', 40)->nullable();
            $t->text('address');
            $t->string('area', 80)->nullable();                            // route or zone, e.g. Mirpur
            $t->foreignId('driver_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('vehicle', 40)->nullable();
            $t->string('status', 12)->default('pending');                  // pending | packed | dispatched | delivered | failed | cancelled
            $t->date('scheduled_for')->nullable();
            $t->decimal('cod_amount', 14, 2)->default(0);                  // cash to collect at the door
            $t->decimal('collected_amount', 14, 2)->nullable();
            $t->string('received_by', 120)->nullable();
            $t->string('failure_reason', 255)->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamp('packed_at')->nullable();
            $t->timestamp('dispatched_at')->nullable();
            $t->timestamp('delivered_at')->nullable();
            $t->timestamps();
            $t->unique(['business_id', 'sequence']);
            $t->index(['business_id', 'status']);
            $t->index(['business_id', 'driver_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('deliveries');
        Schema::dropIfExists('price_list_items');
        Schema::dropIfExists('price_lists');
        Schema::dropIfExists('production_order_lines');
        Schema::dropIfExists('production_orders');
        Schema::dropIfExists('bom_lines');
        Schema::dropIfExists('boms');
        Schema::table('stock_movements', function (Blueprint $t) {
            $t->enum('type', $this->movementTypes)->change();
        });
    }
};
