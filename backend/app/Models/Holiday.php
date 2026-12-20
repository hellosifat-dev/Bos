<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;

class Holiday extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['date'];

    protected $fillable = ['tenant_id', 'business_id', 'name', 'date'];

    protected function casts(): array { return ['date' => 'date:Y-m-d']; }
}
