<?php

use Illuminate\Support\Facades\Schedule;

// Remove one-time codes that are used or expired (see UserOtp::prunable).
Schedule::command('model:prune', ['--model' => [\App\Models\UserOtp::class]])->daily();

// Remove login tokens past their expiry (SANCTUM_TOKEN_EXPIRATION), keeping a day of grace.
Schedule::command('sanctum:prune-expired', ['--hours' => 24])->daily();
