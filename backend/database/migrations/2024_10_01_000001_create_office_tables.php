<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Corporate office: projects and tasks (checklists, comments, time logs),
 * notice board, calendar and holidays, office assets with depreciation,
 * document folders and files, shifts and rosters.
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

        // ── Projects and tasks ─────────────────────────────────────────
        Schema::create('projects', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->string('code', 20)->nullable();
            $t->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('manager_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('status', 12)->default('active');      // planning | active | on_hold | done | cancelled
            $t->date('start_date')->nullable();
            $t->date('due_date')->nullable();
            $t->decimal('budget', 14, 2)->nullable();
            $t->string('color', 9)->default('#2563eb');
            $t->text('description')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['business_id', 'status']);
        });

        Schema::create('project_members', function (Blueprint $t) {
            $t->id();
            $t->foreignId('project_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->timestamps();
            $t->unique(['project_id', 'user_id']);
        });

        Schema::create('tasks', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
            $t->string('title');
            $t->text('description')->nullable();
            $t->string('status', 10)->default('todo');         // todo | doing | review | done
            $t->string('priority', 10)->default('normal');     // low | normal | high | urgent
            $t->foreignId('assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $t->date('due_date')->nullable();
            $t->decimal('estimate_hours', 8, 2)->nullable();
            $t->unsignedInteger('position')->default(0);
            $t->timestamp('completed_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['business_id', 'project_id', 'status']);
            $t->index(['business_id', 'assignee_id', 'status']);
        });

        Schema::create('task_checklist_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('task_id')->constrained()->cascadeOnDelete();
            $t->string('text');
            $t->boolean('done')->default(false);
            $t->unsignedSmallInteger('position')->default(0);
            $t->timestamps();
        });

        Schema::create('task_comments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('task_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $t->text('body');
            $t->timestamps();
        });

        Schema::create('time_logs', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('task_id')->constrained()->cascadeOnDelete();
            $t->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->date('date');
            $t->unsignedInteger('minutes');
            $t->string('note')->nullable();
            $t->timestamps();
            $t->index(['business_id', 'project_id', 'date']);
        });

        // ── Notice board ───────────────────────────────────────────────
        Schema::create('notices', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('title');
            $t->text('body');
            $t->string('audience', 12)->default('all');        // all | department | branch
            $t->foreignId('department_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->boolean('pinned')->default(false);
            $t->date('expires_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('notice_reads', function (Blueprint $t) {
            $t->id();
            $t->foreignId('notice_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->timestamp('read_at');
            $t->unique(['notice_id', 'user_id']);
        });

        // ── Calendar ───────────────────────────────────────────────────
        Schema::create('events', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('title');
            $t->text('description')->nullable();
            $t->string('kind', 10)->default('meeting');        // meeting | event | reminder
            $t->dateTime('starts_at');
            $t->dateTime('ends_at');
            $t->boolean('all_day')->default(false);
            $t->string('location')->nullable();
            $t->foreignId('project_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['business_id', 'starts_at']);
        });

        Schema::create('event_attendees', function (Blueprint $t) {
            $t->id();
            $t->foreignId('event_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('response', 8)->default('pending');     // pending | yes | no
            $t->timestamps();
            $t->unique(['event_id', 'user_id']);
        });

        Schema::create('holidays', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->date('date');
            $t->timestamps();
            $t->unique(['business_id', 'date']);
        });

        // ── Office assets ──────────────────────────────────────────────
        Schema::create('assets', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->unsignedInteger('sequence');
            $t->string('tag', 20);
            $t->string('name');
            $t->string('category', 64)->nullable();
            $t->string('serial_number')->nullable();
            $t->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $t->string('location')->nullable();
            $t->date('purchase_date');
            $t->decimal('cost', 14, 2);
            $t->decimal('salvage_value', 14, 2)->default(0);
            $t->unsignedSmallInteger('useful_life_months')->default(36);
            $t->decimal('accumulated_depreciation', 14, 2)->default(0);
            $t->string('last_depreciated_period', 7)->nullable();
            $t->boolean('capitalized')->default(false);        // purchase was posted to the books
            $t->string('status', 10)->default('in_store');     // in_store | assigned | repair | retired
            $t->foreignId('employee_id')->nullable()->constrained()->nullOnDelete();
            $t->date('retired_at')->nullable();
            $t->text('notes')->nullable();
            $t->timestamps();
            $t->unique(['business_id', 'tag']);
            $t->index(['business_id', 'status']);
        });

        Schema::create('asset_assignments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('asset_id')->constrained()->cascadeOnDelete();
            $t->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $t->date('assigned_at');
            $t->date('returned_at')->nullable();
            $t->string('condition_out')->nullable();
            $t->string('condition_in')->nullable();
            $t->foreignId('by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('asset_maintenance', function (Blueprint $t) {
            $t->id();
            $t->foreignId('asset_id')->constrained()->cascadeOnDelete();
            $t->date('date');
            $t->string('description');
            $t->string('vendor')->nullable();
            $t->decimal('cost', 14, 2)->default(0);
            $t->foreignId('journal_entry_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('depreciation_runs', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('period', 7);
            $t->decimal('total', 14, 2)->default(0);
            $t->unsignedInteger('assets_count')->default(0);
            $t->foreignId('journal_entry_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['business_id', 'period']);
        });

        // ── Documents ──────────────────────────────────────────────────
        Schema::create('document_folders', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->foreignId('parent_id')->nullable()->constrained('document_folders')->cascadeOnDelete();
            $t->json('roles')->nullable();                     // role slugs that may open it; null = everyone
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        Schema::create('documents', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('folder_id')->nullable()->constrained('document_folders')->cascadeOnDelete();
            $t->nullableMorphs('attachable');                  // e.g. a task's attachments
            $t->string('name');
            $t->string('path');
            $t->string('mime', 120)->nullable();
            $t->unsignedBigInteger('size')->default(0);
            $t->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        // ── Shifts and rosters ─────────────────────────────────────────
        Schema::create('shifts', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->string('name');
            $t->string('start_time', 5);                       // HH:MM
            $t->string('end_time', 5);
            $t->unsignedSmallInteger('break_minutes')->default(0);
            $t->string('color', 9)->default('#0ea5e9');
            $t->timestamps();
        });

        Schema::create('shift_assignments', function (Blueprint $t) use ($scoped) {
            $scoped($t);
            $t->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $t->foreignId('shift_id')->constrained()->cascadeOnDelete();
            $t->date('date');
            $t->timestamps();
            $t->unique(['employee_id', 'date']);
            $t->index(['business_id', 'date']);
        });
    }

    public function down(): void
    {
        foreach (['shift_assignments', 'shifts', 'documents', 'document_folders', 'depreciation_runs', 'asset_maintenance', 'asset_assignments', 'assets',
            'holidays', 'event_attendees', 'events', 'notice_reads', 'notices', 'time_logs', 'task_comments', 'task_checklist_items', 'tasks', 'project_members', 'projects'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
