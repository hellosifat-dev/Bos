<?php

namespace App\Http\Requests\User;

use App\Support\BusinessScope;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateUserRequest extends FormRequest
{
    public function authorize(): bool { return true; }

    public function rules(): array
    {
        return [
            'name'      => 'sometimes|string|max:255',
            'email'     => ['sometimes', 'email', Rule::unique('users')->ignore($this->route('id'))],
            'phone'     => ['nullable', 'string', Rule::unique('users')->ignore($this->route('id'))],
            'password'  => 'nullable|string|min:8',
            'status'    => 'in:active,inactive,suspended',
            // Replaces the user's role in the current business when present.
            'role_id'   => ['sometimes', 'nullable', BusinessScope::assignableRole()],
            'branch_id' => ['sometimes', 'nullable', BusinessScope::branch()],
        ];
    }
}