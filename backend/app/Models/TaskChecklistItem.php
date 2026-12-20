<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class TaskChecklistItem extends Model
{
    protected $fillable = ['task_id', 'text', 'done', 'position'];

    protected function casts(): array { return ['done' => 'boolean']; }
}
