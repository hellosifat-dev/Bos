<?php

namespace App\Http\Requests\Business;

use Illuminate\Foundation\Http\FormRequest;

class UpdateBusinessRequest extends FormRequest
{
    public function authorize(): bool { return true; }

    public function rules(): array
    {
        return [
            'name'       => 'sometimes|string|max:255',
            'legal_name' => 'nullable|string|max:255',
            'business_type' => 'sometimes|in:retail,ecommerce,wholesale,b2b,restaurant,service,manufacturing,pharmacy,corporate,multi_branch,subscription,other',
            'business_types'   => 'sometimes|array|min:1|max:12',
            'business_types.*' => 'distinct|in:retail,ecommerce,wholesale,b2b,restaurant,service,manufacturing,pharmacy,corporate,multi_branch,subscription,other',
            'tax_number' => 'nullable|string|max:64',
            'country'    => 'sometimes|string|size:2',
            'email'      => 'nullable|email',
            'phone'      => 'nullable|string',
            'address'    => 'nullable|array',
            'currency'   => 'sometimes|string|size:3',
            'timezone'   => 'sometimes|string',
            'language'   => 'nullable|string',
            'logo'       => 'nullable|string',
            'favicon'    => 'nullable|string',
            'settings'   => 'nullable|array',
            'settings.weekend_days'   => 'sometimes|array|max:6',
            'settings.weekend_days.*' => 'integer|between:0,6|distinct',
        ];
    }
}
