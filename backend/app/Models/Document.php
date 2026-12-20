<?php

namespace App\Models;

use App\Models\Concerns\BusinessScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphTo;

class Document extends Model
{
    use BusinessScoped;

    protected $fillable = ['tenant_id', 'business_id', 'folder_id', 'attachable_type', 'attachable_id', 'name', 'path', 'mime', 'size', 'uploaded_by'];

    /** The storage path is internal; files are fetched through the download endpoint. */
    protected $hidden = ['path'];

    public function folder(): BelongsTo { return $this->belongsTo(DocumentFolder::class, 'folder_id'); }
    public function uploader(): BelongsTo { return $this->belongsTo(User::class, 'uploaded_by'); }
    public function attachable(): MorphTo { return $this->morphTo(); }
}
