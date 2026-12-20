<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CommissionEntry extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'employee_id', 'order_id', 'base', 'rate', 'amount', 'note', 'payroll_run_id'];

    protected function casts(): array { return ['base' => 'decimal:2', 'rate' => 'decimal:2', 'amount' => 'decimal:2']; }

    public function employee(): BelongsTo { return $this->belongsTo(Employee::class)->withTrashed(); }
    public function order(): BelongsTo { return $this->belongsTo(Order::class); }
    public function payrollRun(): BelongsTo { return $this->belongsTo(PayrollRun::class); }
}
