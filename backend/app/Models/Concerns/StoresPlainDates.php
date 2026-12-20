<?php

namespace App\Models\Concerns;

use Illuminate\Support\Carbon;

/**
 * Keep date-only columns as "Y-m-d". With a plain `date` cast Laravel writes
 * "Y-m-d 00:00:00", which breaks equality, unique keys and range checks on
 * SQLite. List the columns in `$plainDates`.
 */
trait StoresPlainDates
{
    public function setAttribute($key, $value)
    {
        if (in_array($key, $this->plainDates ?? [], true) && $value !== null && $value !== '') {
            $this->attributes[$key] = Carbon::parse($value)->toDateString();
            return $this;
        }
        return parent::setAttribute($key, $value);
    }
}
