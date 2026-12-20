import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Clock, LifeBuoy, Plus } from 'lucide-react'
import { personName, supportApi, ticketPriorities, type TicketPriority } from '@/api/support'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { getErrorMessage, timeAgo } from '@/utils/format'
import { Avatar } from '../office/officeUi'
import { TicketStatusBadge } from './supportUi'

const textareaCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20'

/** Shown when the business has the support desk switched off. */
function DeskOff() {
  return (
    <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
      <LifeBuoy className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
      <p className="mt-3 font-medium text-gray-900">Help requests are not in use here</p>
      <p className="mt-1 text-sm text-gray-500">The support desk is switched off for this business. Ask the owner to switch it on under Settings, Apps.</p>
    </div>
  )
}
const isOff = (e: unknown) => (e as { response?: { status?: number } })?.response?.status === 403

export function MyRequestsPage() {
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['my-requests'], queryFn: supportApi.myRequests, retry: (n, e) => !isOff(e) && n < 2 })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">My requests</h1>
          <p className="text-sm text-gray-500">Ask the support team for help and follow their answers.</p>
        </div>
        {!isOff(error) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAsking(true)}>Ask for help</Button>}
      </div>

      {isLoading ? <PageSpinner /> : isOff(error) ? <DeskOff /> : error ? <ErrorState error={error} title="Could not load your requests." onRetry={() => refetch()} /> : (
        (data ?? []).length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
            <p className="font-medium text-gray-900">No requests yet</p>
            <p className="mt-1 text-sm text-gray-500">Laptop broken, payslip question, need a new ID card? Ask here and the team will answer.</p>
            <Button className="mt-4" icon={<Plus className="h-4 w-4" />} onClick={() => setAsking(true)}>Ask for help</Button>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {data!.map((t) => (
              <li key={t.id}>
                <Link to={`/app/my-requests/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-gray-900"><span className="mr-2 font-mono text-xs text-gray-400">{t.number}</span>{t.subject}</p>
                    <p className="text-xs text-gray-500">{t.category?.name ?? 'General'} · {t.assignee ? `with ${personName(t.assignee)}` : 'waiting for someone to pick it up'} · {timeAgo(t.last_activity_at ?? t.created_at)}</p>
                  </div>
                  <TicketStatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
      <AskForHelpModal open={asking} onClose={() => setAsking(false)} onSent={(id) => navigate(`/app/my-requests/${id}`)} />
    </div>
  )
}

export function AskForHelpModal({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent?: (id: number) => void }) {
  const qc = useQueryClient()
  const categories = useQuery({ queryKey: ['my-request-categories'], queryFn: supportApi.myCategories, enabled: open })
  const [f, setF] = useState({ subject: '', description: '', category_id: '', priority: 'normal' as TicketPriority })
  const send = useMutation({
    mutationFn: () => supportApi.raise({ subject: f.subject.trim(), description: f.description.trim() || undefined, priority: f.priority, category_id: f.category_id ? Number(f.category_id) : null }),
    onSuccess: (r) => {
      toast.success(r.message); qc.invalidateQueries({ queryKey: ['my-requests'] })
      setF({ subject: '', description: '', category_id: '', priority: 'normal' }); onClose(); onSent?.(r.data.id)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title="Ask for help" subtitle="The support team sees this and answers here."
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.subject.trim()} loading={send.isPending} onClick={() => send.mutate()}>Send request</Button></>}>
      <div className="space-y-4">
        <Input label="What do you need? *" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. My laptop will not charge" autoFocus />
        <div>
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="ask-desc">Details</label>
          <textarea id="ask-desc" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={textareaCls} placeholder="When it started, what you tried." />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Select label="Kind of help" value={f.category_id} placeholder="General" onChange={(e) => setF({ ...f, category_id: e.target.value })}
                  options={(categories.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))} />
          <Select label="How urgent" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TicketPriority })} options={ticketPriorities} />
        </div>
      </div>
    </Modal>
  )
}

export function MyRequestDetailPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const [body, setBody] = useState('')
  const { data: t, isLoading, error, refetch } = useQuery({ queryKey: ['my-request', id], queryFn: () => supportApi.myRequest(id!) })
  const reply = useMutation({
    mutationFn: () => supportApi.replyToMine(Number(id), body.trim()),
    onSuccess: () => { setBody(''); qc.invalidateQueries({ queryKey: ['my-request', id] }); qc.invalidateQueries({ queryKey: ['my-requests'] }) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) return <PageSpinner />
  if (isOff(error)) return <DeskOff />
  if (error || !t) return <ErrorState error={error} title="Could not load this request." onRetry={() => refetch()} />

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link to="/app/my-requests" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft className="h-4 w-4" aria-hidden />My requests</Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">{t.subject}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500">
          <span className="font-mono">{t.number}</span><TicketStatusBadge status={t.status} />
          <span>{t.assignee ? `${personName(t.assignee)} is on it` : 'Waiting for someone to pick it up'}</span>
        </p>
      </div>

      {t.description && <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="whitespace-pre-wrap text-sm text-gray-800">{t.description}</p></div>}

      <ol className="space-y-3" aria-label="Conversation">
        {t.messages.map((m) => m.kind === 'event' ? (
          <li key={m.id} className="flex items-center gap-2 px-1 text-xs text-gray-500">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden /><span><span className="font-medium text-gray-700">{personName(m.user)}</span> {m.body.charAt(0).toLowerCase() + m.body.slice(1)}</span>
            <span className="ml-auto shrink-0">{timeAgo(m.created_at)}</span>
          </li>
        ) : (
          <li key={m.id} className={`rounded-xl border p-4 ${m.user_id === t.requester_id ? 'ml-8 border-primary-100 bg-primary-50/50' : 'mr-8 border-gray-200 bg-white'}`}>
            <div className="mb-1.5 flex items-center gap-2 text-xs">
              <Avatar person={m.user} /><span className="font-medium text-gray-900">{m.user_id === t.requester_id ? 'You' : personName(m.user)}</span>
              <span className="ml-auto text-gray-400">{timeAgo(m.created_at)}</span>
            </div>
            <p className="whitespace-pre-wrap text-sm text-gray-800">{m.body}</p>
          </li>
        ))}
      </ol>

      {t.status === 'closed' ? (
        <p className="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-600">This request is closed. If you still need help, ask again from My requests.</p>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white p-3">
          <label htmlFor="my-reply" className="sr-only">Your reply</label>
          <textarea id="my-reply" rows={3} value={body} onChange={(e) => setBody(e.target.value)} className={textareaCls}
                    placeholder={t.status === 'resolved' ? 'Still not fixed? Reply and it opens again.' : 'Add something or answer their question.'} />
          <div className="mt-2 flex justify-end"><Button size="sm" disabled={!body.trim()} loading={reply.isPending} onClick={() => reply.mutate()}>Send</Button></div>
        </div>
      )}
    </div>
  )
}
