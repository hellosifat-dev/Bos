<?php

use Illuminate\Support\Facades\Schedule;

// Remove one-time codes that are used or expired (see UserOtp::prunable).
Schedule::command('model:prune', ['--model' => [\App\Models\UserOtp::class]])->daily();

// Remove login tokens past their expiry (SANCTUM_TOKEN_EXPIRATION), keeping a day of grace.
Schedule::command('sanctum:prune-expired', ['--hours' => 24])->daily();

// Public demo: back to fresh sample data every night (Dhaka time).
if (config('bos.demo.enabled')) {
    Schedule::command('bos:demo')->dailyAt('04:00')->timezone('Asia/Dhaka')->withoutOverlapping();
    // A few walk-in sales every hour in shop hours, so today's figures move.
    Schedule::command('bos:demo --tick')->hourlyAt(17)->between('9:00', '21:00')->timezone('Asia/Dhaka')->withoutOverlapping();
}
