import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Download, FileText, Folder as FolderIcon, FolderPlus, Lock, Pencil, Search, Trash2, Upload } from 'lucide-react'
import { downloadDocument, fileSize, officeApi, personName, type DocumentFile, type Folder } from '@/api/office'
import apiClient from '@/api/client'
import { useAuthStore } from '@/stores/authStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Pagination } from '@/components/ui/Table'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, getErrorMessage } from '@/utils/format'

export function DocumentsPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const me = Number(useAuthStore((s) => s.user?.id))
  const fileInput = useRef<HTMLInputElement>(null)
  const [folder, setFolder] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [folderForm, setFolderForm] = useState<{ folder?: Folder } | null>(null)
  const [removing, setRemoving] = useState<DocumentFile | null>(null)
  const [removingFolder, setRemovingFolder] = useState<Folder | null>(null)
  const q = useDebouncedValue(search, 300)

  const folders = useQuery({ queryKey: ['doc-folders'], queryFn: () => officeApi.folders() })
  const docs = useQuery({
    queryKey: ['documents', folder, q, page],
    queryFn: () => officeApi.documents({ folder_id: folder ?? undefined, search: q || undefined, page, per_page: 30 }),
  })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['documents'] }); qc.invalidateQueries({ queryKey: ['doc-folders'] }) }
  const upload = useMutation({
    mutationFn: async (files: File[]) => { for (const f of files) await officeApi.upload(f, folder) },
    onSuccess: (_d, files) => { toast.success(files.length > 1 ? `${files.length} files uploaded.` : 'File uploaded.'); refresh() },
    onError: (e) => { toast.error(getErrorMessage(e)); refresh() },
  })
  const remove = useMutation({
    mutationFn: (id: number) => officeApi.deleteDocument(id),
    onSuccess: () => { toast.success('File deleted.'); setRemoving(null); refresh() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const removeFolder = useMutation({
    mutationFn: (id: number) => officeApi.deleteFolder(id),
    onSuccess: () => { toast.success('Folder deleted.'); setRemovingFolder(null); setFolder(null); refresh() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const current = folders.data?.find((f) => f.id === folder)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Documents</h1>
          <p className="text-sm text-gray-500">Policies, contracts and forms in one place. A folder can be kept to some roles only.</p>
        </div>
        <div className="flex gap-2">
          {can('create', 'documents') && <Button variant="secondary" icon={<FolderPlus className="h-4 w-4" />} onClick={() => setFolderForm({})}>New folder</Button>}
          {can('create', 'documents') && <Button icon={<Upload className="h-4 w-4" />} loading={upload.isPending} onClick={() => fileInput.current?.click()}>Upload</Button>}
          <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) upload.mutate(files); e.target.value = '' }} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Folders" className="self-start rounded-xl border border-gray-200 bg-white p-2">
          {folders.isLoading ? <PageSpinner /> : folders.error ? <ErrorState error={folders.error} title="Could not load folders." onRetry={() => folders.refetch()} /> : (
            <ul className="space-y-0.5">
              <FolderButton active={folder === null} onClick={() => { setFolder(null); setPage(1) }} name="All files" />
              {folders.data!.map((f) => (
                <FolderButton key={f.id} active={folder === f.id} onClick={() => { setFolder(f.id); setPage(1) }} name={f.name} count={f.documents_count} locked={!!f.roles?.length} />
              ))}
            </ul>
          )}
        </nav>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-gray-900">{current?.name ?? 'All files'}</h2>
              {current?.roles?.length ? <span className="inline-flex items-center gap-1 text-xs text-gray-500"><Lock className="h-3 w-3" aria-hidden />{current.roles.join(', ')}</span> : null}
              {current && can('edit', 'documents') && <button type="button" className="rounded p-1 text-gray-400 hover:text-gray-700" aria-label="Edit folder" onClick={() => setFolderForm({ folder: current })}><Pencil className="h-4 w-4" /></button>}
              {current && can('delete', 'documents') && <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600" aria-label="Delete folder" onClick={() => setRemovingFolder(current)}><Trash2 className="h-4 w-4" /></button>}
            </div>
            <div className="w-full sm:w-64">
              <Input aria-label="Search files" placeholder="Search files" leftIcon={<Search className="h-4 w-4" />} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white"
               onDragOver={(e) => { if (can('create', 'documents')) e.preventDefault() }}
               onDrop={(e) => { e.preventDefault(); const files = Array.from(e.dataTransfer.files); if (files.length && can('create', 'documents')) upload.mutate(files) }}>
            {docs.isLoading ? <PageSpinner /> : docs.error ? <ErrorState error={docs.error} title="Could not load files." onRetry={() => docs.refetch()} /> : (
              docs.data!.data.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <FileText className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
                  <p className="mt-3 font-medium text-gray-900">{q ? 'No files match.' : 'No files here yet'}</p>
                  {!q && can('create', 'documents') && <p className="mt-1 text-sm text-gray-500">Upload, or drop files onto this box. Up to 20 MB each.</p>}
                </div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {docs.data!.data.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                      <FileText className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <button type="button" className="block max-w-full truncate text-left text-sm font-medium text-gray-900 hover:underline" onClick={() => downloadDocument(d).catch((e) => toast.error(getErrorMessage(e)))}>{d.name}</button>
                        <p className="text-xs text-gray-500">{fileSize(d.size)} · {formatDate(d.created_at)}{d.uploader ? ` · ${personName(d.uploader)}` : ''}{folder === null && d.folder ? ` · ${d.folder.name}` : ''}</p>
                      </div>
                      <Button variant="ghost" size="sm" aria-label={`Download ${d.name}`} icon={<Download className="h-4 w-4" />} onClick={() => downloadDocument(d).catch((e) => toast.error(getErrorMessage(e)))} />
                      {(d.uploaded_by === me || can('delete', 'documents')) && <Button variant="ghost" size="sm" aria-label={`Delete ${d.name}`} icon={<Trash2 className="h-4 w-4" />} onClick={() => setRemoving(d)} />}
                    </li>
                  ))}
                </ul>
              )
            )}
            {docs.data && docs.data.meta.last_page > 1 && <div className="border-t border-gray-100 px-4 py-3"><Pagination page={page} total={docs.data.meta.total} perPage={docs.data.meta.per_page} onChange={setPage} /></div>}
          </div>
        </section>
      </div>

      <FolderFormModal open={!!folderForm} onClose={() => setFolderForm(null)} folder={folderForm?.folder} onSaved={(f) => setFolder(f.id)} />
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} loading={remove.isPending} title={`Delete ${removing?.name ?? 'this file'}?`} confirmLabel="Delete file">
        The file is removed for everyone.
      </ConfirmDialog>
      <ConfirmDialog open={!!removingFolder} onClose={() => setRemovingFolder(null)} onConfirm={() => removingFolder && removeFolder.mutate(removingFolder.id)} loading={removeFolder.isPending} title={`Delete the ${removingFolder?.name ?? ''} folder?`} confirmLabel="Delete folder">
        Only an empty folder can be deleted. Move or delete its files first.
      </ConfirmDialog>
    </div>
  )
}

function FolderButton({ active, onClick, name, count, locked }: { active: boolean; onClick: () => void; name: string; count?: number; locked?: boolean }) {
  return (
    <li>
      <button type="button" onClick={onClick} aria-current={active ? 'true' : undefined}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${active ? 'bg-primary-50 font-medium text-primary-800' : 'text-gray-700 hover:bg-gray-50'}`}>
        <FolderIcon className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate">{name}</span>
        {locked && <Lock className="h-3 w-3 text-gray-400" aria-label="Limited to some roles" />}
        {count !== undefined && <span className="text-xs text-gray-400">{count}</span>}
      </button>
    </li>
  )
}

function FolderFormModal({ open, onClose, folder, onSaved }: { open: boolean; onClose: () => void; folder?: Folder; onSaved: (f: Folder) => void }) {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [name, setName] = useState('')
  const [roles, setRoles] = useState<string[]>([])
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) { setName(folder?.name ?? ''); setRoles(folder?.roles ?? []) }
  }
  const manage = can('manage', 'documents')
  const roleList = useQuery({
    queryKey: ['roles', 'all'], enabled: open && manage,
    queryFn: () => apiClient.get('/roles', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string; slug: string }>),
  })
  const save = useMutation({
    mutationFn: () => officeApi.saveFolder({ name, ...(manage ? { roles: roles.length ? roles : null } : {}) }, folder?.id),
    onSuccess: (r) => { toast.success(folder ? 'Folder saved.' : 'Folder made.'); qc.invalidateQueries({ queryKey: ['doc-folders'] }); onClose(); onSaved(r.data) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  const toggle = (slug: string) => setRoles(roles.includes(slug) ? roles.filter((r) => r !== slug) : [...roles, slug])
  return (
    <Modal open={open} onClose={onClose} title={folder ? 'Edit folder' : 'New folder'}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{folder ? 'Save folder' : 'Make folder'}</Button></>}>
      <div className="space-y-4">
        <Input label="Folder name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HR policies" autoFocus />
        {manage && (
          <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-gray-700">Who can open it</legend>
            <p className="mb-2 text-xs text-gray-500">Pick none to let everyone open it. Owners and document managers can always open every folder.</p>
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              {(roleList.data ?? []).map((r) => (
                <button key={r.slug} type="button" aria-pressed={roles.includes(r.slug)} onClick={() => toggle(r.slug)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${roles.includes(r.slug) ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>{r.name}</button>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  )
}
