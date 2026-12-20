<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The signed-in user's notifications in the current business. */
class NotificationController extends Controller
{
    private function mine(Request $request)
    {
        return $request->user()->notifications()->where('business_id', app('current_business')->id);
    }

    public function index(Request $request): JsonResponse
    {
        $items = $this->mine($request)->latest()->limit(min((int) $request->query('limit', 30), 100))->get()
            ->map(fn ($n) => [
                'id'         => $n->id,
                'title'      => $n->data['title'] ?? '',
                'body'       => $n->data['body'] ?? null,
                'link'       => $n->data['link'] ?? null,
                'kind'       => $n->data['kind'] ?? 'info',
                'read_at'    => $n->read_at,
                'created_at' => $n->created_at,
            ]);

        return response()->json(['success' => true, 'data' => $items, 'meta' => ['unread' => $this->mine($request)->whereNull('read_at')->count()]]);
    }

    public function read(Request $request, string $id): JsonResponse
    {
        $this->mine($request)->whereKey($id)->firstOrFail()->markAsRead();
        return response()->json(['success' => true]);
    }

    public function readAll(Request $request): JsonResponse
    {
        $this->mine($request)->whereNull('read_at')->update(['read_at' => now()]);
        return response()->json(['success' => true]);
    }
}
