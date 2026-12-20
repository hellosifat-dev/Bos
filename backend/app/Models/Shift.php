<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;

class Shift extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'start_time', 'end_time', 'break_minutes', 'color'];
}
