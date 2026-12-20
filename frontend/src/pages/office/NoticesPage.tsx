import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Megaphone, Pin, Plus, Trash2 } from 'lucide-react'
import { officeApi, personName, type Notice } from '@/api/office'
import apiClient from '@/api/client'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Pagination } from '@/components/ui/Table'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, timeAgo } from '@/utils/format'
import { Avatar } from './officeUi'

const audienceLabel = (n: Notice) => n.audience === 'department' ? `${n.department?.name ?? 'One'} team` : n.audience === 'branch' ? `${n.branch?.name ?? 'One'} branch` : 'Everyone'

export function NoticesPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [page, setPage] = useState(1)
  const [unread, setUnread] = useState(false)
  const [creating, setCreating] = useState(false)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['notices', page, unread], queryFn: () => officeApi.notices({ page, per_page: 20, unread: unread ? 1 : undefined }) })

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Notice board</h1>
          <p className="text-sm text-gray-500">Company news and announcements. Opening a notice marks it read.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" className="rounded border-gray-300" checked={unread} onChange={(e) => { setUnread(e.target.checked); setPage(1) }} /> Unread only</label>
          {can('create', 'notices') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Post notice</Button>}
        </div>
      </div>

      {isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load notices." onRetry={() => refetch()} /> : (
        <>
          {data!.data.length === 0 && (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
              <Megaphone className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
              <p className="mt-3 font-medium text-gray-900">{unread ? 'You have read everything.' : 'No notices yet'}</p>
              {!unread && can('create', 'notices') && <p className="mt-1 text-sm text-gray-500">Post one to tell the whole team, one department or one branch.</p>}
            </div>
          )}
          <ul className="space-y-3">
            {data!.data.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => navigate(`/app/notices/${n.id}`)}
                        className={`block w-full rounded-xl border bg-white p-4 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 ${n.pinned ? 'border-amber-300' : 'border-gray-200'}`}>
                  <div className="flex items-start gap-3">
                    {!n.read_by_me && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary-600" aria-label="Unread" />}
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-semibold text-gray-900">{n.pinned && <Pin className="h-4 w-4 text-amber-500" aria-label="Pinned" />}{n.title}</p>
                      <p className="mt-1 line-clamp-2 text-sm text-gray-600">{n.body}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-gray-500">
                        <span>{personName(n.author) || 'Office'} · {timeAgo(n.created_at)}</span>
                        <Badge variant="default" size="sm">{audienceLabel(n)}</Badge>
                        {can('create', 'notices') && <span>{n.reads_count} read</span>}
                        {n.expires_at && <span>Until {formatDate(n.expires_at)}</span>}
                      </p>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {data!.meta.last_page > 1 && <Pagination page={page} total={data!.meta.total} perPage={data!.meta.per_page} onChange={setPage} />}
        </>
      )}
      <NoticeFormModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}

export function NoticeDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const notice = useQuery({ queryKey: ['notice', id], queryFn: async () => { const n = await officeApi.notice(id!); qc.invalidateQueries({ queryKey: ['notices'] }); qc.invalidateQueries({ queryKey: ['me'] }); return n } })
  const reads = useQuery({ queryKey: ['notice', id, 'reads'], queryFn: () => officeApi.noticeReads(Number(id)), enabled: can('create', 'notices') })
  const remove = useMutation({
    mutationFn: () => officeApi.deleteNotice(Number(id)),
    onSuccess: () => { toast.success('Notice deleted.'); qc.invalidateQueries({ queryKey: ['notices'] }); navigate('/app/notices') },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (notice.isLoading) return <PageSpinner />
  if (notice.error || !notice.data) return <ErrorState error={notice.error} title="Could not load this notice." onRetry={() => notice.refetch()} />
  const n = notice.data

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link to="/app/notices" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Notice board</Link>
      <article className="rounded-xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">{n.pinned && <Pin className="h-5 w-5 text-amber-500" aria-label="Pinned" />}{n.title}</h1>
            <p className="mt-1 text-sm text-gray-500">{personName(n.author) || 'Office'} · {formatDate(n.created_at)} · for {audienceLabel(n).toLowerCase()}</p>
          </div>
          <div className="flex gap-2">
            {can('edit', 'notices') && <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>}
            {can('delete', 'notices') && <Button variant="ghost" aria-label="Delete notice" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)} />}
          </div>
        </div>
        <div className="mt-5 max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-gray-800">{n.body}</div>
      </article>

      {reads.data && (
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Read by {reads.data.read.length}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {reads.data.read.map((r) => <li key={r.user_id} className="flex items-center justify-between"><span className="flex items-center gap-2"><Avatar person={r.user} />{personName(r.user)}</span><span className="text-xs text-gray-400">{timeAgo(r.read_at)}</span></li>)}
            </ul>
          </section>
          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Not read yet {reads.data.not_read.length}</h2>
            {reads.data.not_read.length === 0 ? <p className="mt-3 text-sm text-gray-500">Everyone with a login has read it.</p> : (
              <ul className="mt-3 space-y-1.5 text-sm text-gray-700">{reads.data.not_read.map((e) => <li key={e.id}>{e.name}</li>)}</ul>
            )}
          </section>
        </div>
      )}
      <NoticeFormModal open={editing} onClose={() => setEditing(false)} notice={n} />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} title="Delete this notice?" confirmLabel="Delete notice">
        It disappears from everyone's board.
      </ConfirmDialog>
    </div>
  )
}

function NoticeFormModal({ open, onClose, notice }: { open: boolean; onClose: () => void; notice?: Notice }) {
  const qc = useQueryClient()
  const blank = { title: '', body: '', audience: 'all' as Notice['audience'], department_id: '', branch_id: '', pinned: false, expires_at: '' }
  const [f, setF] = useState(blank)
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) setF(notice ? { title: notice.title, body: notice.body, audience: notice.audience, department_id: String(notice.department_id ?? ''), branch_id: String(notice.branch_id ?? ''), pinned: notice.pinned, expires_at: notice.expires_at ?? '' } : blank)
  }
  const departments = useQuery({ queryKey: ['options', '/departments'], queryFn: () => apiClient.get('/departments', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>), enabled: open })
  const branches = useQuery({ queryKey: ['options', '/branches'], queryFn: () => apiClient.get('/branches', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>), enabled: open })
  const save = useMutation({
    mutationFn: () => officeApi.saveNotice({
      ...f, department_id: f.audience === 'department' ? Number(f.department_id) || null : null,
      branch_id: f.audience === 'branch' ? Number(f.branch_id) || null : null, expires_at: f.expires_at || null,
    }, notice?.id),
    onSuccess: () => { toast.success(notice ? 'Notice saved.' : 'Notice posted.'); qc.invalidateQueries({ queryKey: ['notices'] }); qc.invalidateQueries({ queryKey: ['notice'] }); onClose() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title={notice ? 'Edit notice' : 'Post a notice'} size="xl"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.title.trim() || !f.body.trim()} loading={save.isPending} onClick={() => save.mutate()}>{notice ? 'Save notice' : 'Post notice'}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="Title *" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Office closed on 16 December" autoFocus /></div>
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="notice-body">Message *</label>
          <textarea id="notice-body" rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20" />
        </div>
        <Select label="Who should see it" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as Notice['audience'] })}
                options={[{ value: 'all', label: 'Everyone' }, { value: 'department', label: 'One department' }, { value: 'branch', label: 'One branch' }]} />
        {f.audience === 'department' && <Select label="Department" value={f.department_id} placeholder="Choose…" onChange={(e) => setF({ ...f, department_id: e.target.value })} options={(departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))} />}
        {f.audience === 'branch' && <Select label="Branch" value={f.branch_id} placeholder="Choose…" onChange={(e) => setF({ ...f, branch_id: e.target.value })} options={(branches.data ?? []).map((b) => ({ value: String(b.id), label: b.name }))} />}
        {f.audience === 'all' && <div />}
        <Input label="Show until" type="date" value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} hint="Leave empty to keep it up." />
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700"><input type="checkbox" className="rounded border-gray-300" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Pin to the top</label>
      </div>
    </Modal>
  )
}
