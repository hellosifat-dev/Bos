<?php

namespace App\Http\Requests\User;

use App\Support\BusinessScope;
use Illuminate\Foundation\Http\FormRequest;

class StoreUserRequest extends FormRequest
{
    public function authorize(): bool { return true; }

    public function rules(): array
    {
        return [
            'name'            => 'required|string|max:255',
            'email'           => 'required|email|unique:users,email',
            'phone'           => 'nullable|string|unique:users,phone',
            'password'        => 'required|string|min:8',
            'role_id'         => ['nullable', BusinessScope::assignableRole()],
            'branch_id'       => ['nullable', BusinessScope::branch()],
            'department_id'   => ['nullable', BusinessScope::department()],
            'send_invitation' => 'boolean',
        ];
    }
}