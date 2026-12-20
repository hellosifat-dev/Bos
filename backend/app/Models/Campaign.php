<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Campaign extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'channel', 'segment_id', 'coupon_id', 'message', 'status', 'audience_count', 'sent_at', 'created_by'];

    protected function casts(): array { return ['sent_at' => 'datetime']; }

    public function segment(): BelongsTo { return $this->belongsTo(Segment::class); }
    public function coupon(): BelongsTo { return $this->belongsTo(Coupon::class); }
}
