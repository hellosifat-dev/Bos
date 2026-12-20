<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ShiftAssignment extends Model
{
    use BusinessScoped, \App\Models\Concerns\StoresPlainDates;

    protected array $plainDates = ['date'];

    protected $fillable = ['tenant_id', 'business_id', 'employee_id', 'shift_id', 'date'];

    protected function casts(): array { return ['date' => 'date:Y-m-d']; }

    public function employee(): BelongsTo { return $this->belongsTo(Employee::class); }
    public function shift(): BelongsTo { return $this->belongsTo(Shift::class); }
}
