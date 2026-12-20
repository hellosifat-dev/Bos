<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A business can now have several types, and its apps are switched on from them.
 * Existing businesses get their single type as the list; their apps follow it.
 */
return new class extends Migration {
    public function up(): void
    {
        Schema::table('businesses', function (Blueprint $table) {
            $table->json('business_types')->nullable()->after('business_type');
        });

        // Apps follow the business types until the owner picks them by hand (see AppRegistry).
        DB::table('businesses')->orderBy('id')->each(function ($b) {
            DB::table('businesses')->where('id', $b->id)->update([
                'business_types'  => json_encode([$b->business_type ?: 'other']),
                'modules_enabled' => null,
            ]);
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('type');
            $table->morphs('notifiable');
            $table->unsignedBigInteger('business_id')->nullable()->index();
            $table->text('data');
            $table->timestamp('read_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notifications');
        Schema::table('businesses', function (Blueprint $table) {
            $table->dropColumn('business_types');
        });
    }
};
