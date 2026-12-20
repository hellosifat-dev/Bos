<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Support desk: tickets from customers and requests from staff, with
 * categories, a time to answer by (SLA), replies and internal notes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ticket_categories', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->string('name', 80);
            $t->boolean('internal')->default(false);            // offered to staff for their own requests
            $t->unsignedSmallInteger('sla_hours')->nullable();  // overrides the priority's hours
            $t->foreignId('default_assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $t->unsignedSmallInteger('position')->default(0);
            $t->timestamps();
            $t->index(['business_id', 'internal']);
        });

        Schema::create('tickets', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('business_id')->constrained()->cascadeOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->unsignedInteger('sequence');
            $t->string('number', 20);
            $t->string('kind', 10)->default('customer');        // customer | internal
            $t->string('subject');
            $t->text('description')->nullable();
            $t->string('status', 10)->default('open');          // open | pending | resolved | closed
            $t->string('priority', 10)->default('normal');      // low | normal | high | urgent
            $t->string('channel', 10)->default('phone');        // phone | email | walk_in | chat | social | web | internal
            $t->foreignId('category_id')->nullable()->constrained('ticket_categories')->nullOnDelete();
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $t->string('contact_name')->nullable();
            $t->string('contact_phone', 40)->nullable();
            $t->string('contact_email')->nullable();
            $t->foreignId('requester_id')->nullable()->constrained('users')->nullOnDelete();   // staff member, for internal requests
            $t->foreignId('assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamp('due_at')->nullable();
            $t->timestamp('first_response_at')->nullable();
            $t->timestamp('resolved_at')->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->timestamp('last_activity_at')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->unique(['business_id', 'sequence']);
            $t->index(['business_id', 'status', 'due_at']);
            $t->index(['business_id', 'assignee_id', 'status']);
            $t->index(['business_id', 'requester_id']);
        });

        Schema::create('ticket_messages', function (Blueprint $t) {
            $t->id();
            $t->foreignId('ticket_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $t->string('kind', 8)->default('reply');            // reply | note | event
            $t->text('body');
            $t->timestamps();
            $t->index(['ticket_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ticket_messages');
        Schema::dropIfExists('tickets');
        Schema::dropIfExists('ticket_categories');
    }
};
