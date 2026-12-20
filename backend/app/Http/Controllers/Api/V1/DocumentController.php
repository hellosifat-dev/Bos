<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Document;
use App\Models\DocumentFolder;
use App\Models\Task;
use App\Support\BusinessScope;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Company documents in folders. A folder may be limited to some roles; people
 * who manage documents see every folder. Files are stored privately and are
 * only ever sent as downloads.
 */
class DocumentController extends Controller
{
    public const FILE_RULE = 'required|file|max:20480|mimes:pdf,doc,docx,xls,xlsx,csv,ppt,pptx,txt,png,jpg,jpeg,gif,webp,zip';

    public function folders(Request $request): JsonResponse
    {
        $folders = DocumentFolder::withCount('documents')->orderBy('name')->get()
            ->filter(fn ($f) => $this->canOpen($request, $f))->values();
        return response()->json(['success' => true, 'data' => $folders]);
    }

    public function storeFolder(Request $request): JsonResponse
    {
        $data = $this->folderData($request);
        $folder = DocumentFolder::create($data + ['created_by' => $request->user()->id]);
        return response()->json(['success' => true, 'data' => $folder->loadCount('documents')], 201);
    }

    public function updateFolder(Request $request, string $id): JsonResponse
    {
        $folder = DocumentFolder::findOrFail($id);
        $this->authorizeFolder($request, $folder);
        $folder->update($this->folderData($request, $folder));
        return response()->json(['success' => true, 'data' => $folder->loadCount('documents')]);
    }

    public function destroyFolder(Request $request, string $id): JsonResponse
    {
        $folder = DocumentFolder::withCount('documents')->findOrFail($id);
        $this->authorizeFolder($request, $folder);
        if ($folder->documents_count > 0 || $folder->children()->exists()) {
            return response()->json(['success' => false, 'message' => 'Move or delete the files in this folder first.'], 422);
        }
        $folder->delete();
        return response()->json(['success' => true]);
    }

    public function index(Request $request): JsonResponse
    {
        $request->validate(['folder_id' => 'nullable|integer']);
        $folderId = $request->query('folder_id');
        if ($folderId) {
            $this->authorizeFolder($request, DocumentFolder::findOrFail($folderId), false);
        }
        $visible = DocumentFolder::all()->filter(fn ($f) => $this->canOpen($request, $f))->pluck('id');

        $docs = Document::with(['uploader:id,first_name,last_name', 'folder:id,name'])
            ->whereNull('attachable_type')
            ->when($folderId, fn ($q) => $q->where('folder_id', $folderId), fn ($q) => $q->where(fn ($w) => $w->whereNull('folder_id')->orWhereIn('folder_id', $visible)))
            ->when($request->query('search'), fn ($q, $s) => $q->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($s) . '%']))
            ->latest('id')->paginate(BusinessScope::perPage($request->query('per_page'), 25));

        return response()->json(['success' => true, 'data' => $docs->items(), 'meta' => [
            'current_page' => $docs->currentPage(), 'last_page' => $docs->lastPage(), 'per_page' => $docs->perPage(), 'total' => $docs->total(),
        ]]);
    }

    public function store(Request $request): JsonResponse
    {
        $request->validate(['file' => self::FILE_RULE, 'folder_id' => ['nullable', \Illuminate\Validation\Rule::exists('document_folders', 'id')->where('business_id', app('current_business')->id)]]);
        $folder = $request->input('folder_id') ? DocumentFolder::findOrFail($request->input('folder_id')) : null;
        if ($folder) {
            $this->authorizeFolder($request, $folder, false);
        }
        $doc = self::store_file($request->file('file'), $request->user()->id, $folder?->id);
        return response()->json(['success' => true, 'data' => $doc->load('uploader:id,first_name,last_name')], 201);
    }

    public function download(Request $request, string $id): StreamedResponse
    {
        $doc = Document::findOrFail($id);
        $this->authorizeDocument($request, $doc);
        abort_unless(Storage::disk('local')->exists($doc->path), 404, 'The file is missing.');
        return Storage::disk('local')->download($doc->path, $doc->name, ['Content-Type' => 'application/octet-stream', 'X-Content-Type-Options' => 'nosniff']);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $doc = Document::findOrFail($id);
        $this->authorizeDocument($request, $doc);
        $user = $request->user();
        if ($doc->uploaded_by !== $user->id && !BusinessScope::can($user, 'documents.delete') && !BusinessScope::can($user, 'documents.manage')
            && !($doc->attachable instanceof Task && BusinessScope::can($user, 'tasks.manage'))) {
            abort(403, 'You can only delete files you uploaded.');
        }
        Storage::disk('local')->delete($doc->path);
        $doc->delete();
        return response()->json(['success' => true]);
    }

    /** Save an uploaded file for the current business. */
    public static function store_file(UploadedFile $file, int $userId, ?int $folderId = null, ?Model $attachTo = null): Document
    {
        $business = app('current_business');
        $path = $file->storeAs("documents/{$business->id}", Str::uuid() . '.' . strtolower($file->getClientOriginalExtension() ?: 'bin'), 'local');

        return Document::create([
            'folder_id'       => $folderId,
            'attachable_type' => $attachTo ? $attachTo->getMorphClass() : null,
            'attachable_id'   => $attachTo?->getKey(),
            'name'            => mb_substr(basename($file->getClientOriginalName()), 0, 255),
            'path'            => $path,
            'mime'            => $file->getClientMimeType(),
            'size'            => $file->getSize(),
            'uploaded_by'     => $userId,
        ]);
    }

    private function folderData(Request $request, ?DocumentFolder $folder = null): array
    {
        $data = $request->validate([
            'name'      => [$folder ? 'sometimes' : 'required', 'string', 'max:120'],
            'parent_id' => ['nullable', \Illuminate\Validation\Rule::exists('document_folders', 'id')->where('business_id', app('current_business')->id)],
            'roles'     => 'nullable|array',
            'roles.*'   => 'string|max:64',
        ]);
        // Only people who manage documents may limit who can open a folder.
        if (array_key_exists('roles', $data) && !BusinessScope::can($request->user(), 'documents.manage')) {
            unset($data['roles']);
        }
        if (isset($data['roles'])) {
            $data['roles'] = array_values(array_unique($data['roles'])) ?: null;
        }
        return $data;
    }

    private function canOpen(Request $request, DocumentFolder $folder): bool
    {
        $user = $request->user();
        if (empty($folder->roles) || BusinessScope::can($user, 'documents.manage') || BusinessScope::isOwner($user)) {
            return true;
        }
        $mine = $user->rolesForBusiness(app('current_business')->id)->pluck('slug')->all();
        return (bool) array_intersect($mine, $folder->roles);
    }

    private function authorizeFolder(Request $request, DocumentFolder $folder, bool $edit = true): void
    {
        abort_unless($this->canOpen($request, $folder), 403, 'This folder is limited to some roles.');
        if ($edit && !BusinessScope::can($request->user(), 'documents.edit') && !BusinessScope::can($request->user(), 'documents.manage')
            && $folder->created_by !== $request->user()->id) {
            abort(403, 'You cannot change this folder.');
        }
    }

    private function authorizeDocument(Request $request, Document $doc): void
    {
        if ($doc->attachable_type) {
            // Files on a task follow the task's visibility.
            $task = $doc->attachable;
            abort_unless($task instanceof Task && BusinessScope::can($request->user(), 'tasks.view'), 403);
            $visible = app(TaskController::class)->visible($request, $task->id);
            abort_unless($visible, 403, 'You cannot open this task.');
            return;
        }
        abort_unless(BusinessScope::can($request->user(), 'documents.view'), 403);
        if ($doc->folder) {
            abort_unless($this->canOpen($request, $doc->folder), 403, 'This folder is limited to some roles.');
        }
    }
}
