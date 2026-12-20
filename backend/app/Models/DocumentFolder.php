<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DocumentFolder extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'name', 'parent_id', 'roles', 'created_by'];

    protected function casts(): array { return ['roles' => 'array']; }

    public function documents(): HasMany { return $this->hasMany(Document::class, 'folder_id'); }
    public function children(): HasMany { return $this->hasMany(self::class, 'parent_id'); }
}
