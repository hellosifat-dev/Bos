<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PipelineStage extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'position', 'probability', 'kind'];

    public function deals(): HasMany { return $this->hasMany(Deal::class, 'stage_id'); }
}
