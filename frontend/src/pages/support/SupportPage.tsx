import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, CheckCircle2, Clock, Lock, MessageSquare, Plus, Search, Settings2, StickyNote, Trash2 } from 'lucide-react'
import {
  channelLabel, minutesLabel, personName, supportApi, ticketChannels, ticketPriorities, ticketStatuses,
  type Ticket, type TicketInput, type TicketPriority, type TicketStatus, type TicketView,
} from '@/api/support'
import type { Customer, Order } from '@/api/sales'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { Tabs } from '@/components/ui/Tabs'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, getErrorMessage, timeAgo } from '@/utils/format'
import { Avatar, PersonSelect, useTeam } from '../office/officeUi'
import { AnswerBy, TicketPriorityMark, TicketStatusBadge } from './supportUi'
import { SupportSettingsModal } from './SupportSettings'

type Tab = TicketView | 'overview'

const textareaCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20'

export function SupportPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('view') as Tab) || 'mine'
  const [search, setSearch] = useState('')
  const [priority, setPriority] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const term = useDebouncedValue(search, 300)

  const summary = useQuery({ queryKey: ['support-summary'], queryFn: supportApi.summary, refetchInterval: 60_000 })
  const categories = useQuery({ queryKey: ['ticket-categories'], queryFn: supportApi.categories, staleTime: 60_000 })
  const query = { view: tab === 'overview' ? undefined : tab, search: term || undefined, priority: priority || undefined, category_id: category || undefined, page, per_page: 25 }
  const list = useQuery({ queryKey: ['tickets', query], queryFn: () => supportApi.tickets(query), enabled: tab !== 'overview', placeholderData: keepPreviousData })
  const setTab = (v: Tab) => { setParams(v === 'mine' ? {} : { view: v }); setPage(1) }
  const s = summary.data

  const columns: Column<Ticket>[] = [
    { key: 'subject', header: 'Ticket', cell: (t) => (
      <div className="min-w-0 max-w-[16rem] xl:max-w-md">
        <p className="truncate font-medium text-gray-900" title={t.subject}><span className="mr-2 font-mono text-xs text-gray-400">{t.number}</span>{t.subject}</p>
        <p className="truncate text-xs text-gray-500">
          {t.kind === 'internal' ? `Staff: ${personName(t.requester) || t.contact_name || '—'}` : t.customer?.name || t.contact_name || 'No customer'}
          {t.category ? ` · ${t.category.name}` : ''}
        </p>
      </div>
    ) },
    { key: 'status', header: 'Status', cell: (t) => (
      <span className="flex flex-col items-start gap-1"><TicketStatusBadge status={t.status} /><TicketPriorityMark priority={t.priority} /></span>
    ) },
    { key: 'who', header: 'Handled by', cell: (t) => t.assignee ? <span className="flex items-center gap-2 whitespace-nowrap"><Avatar person={t.assignee} />{personName(t.assignee)}</span> : <span className="text-amber-600">Nobody yet</span> },
    { key: 'due', header: 'Answer by', cell: (t) => (
      <span className="flex flex-col gap-0.5 whitespace-nowrap">
        <AnswerBy dueAt={t.due_at} status={t.status} />
        <span className="inline-flex items-center gap-2 text-xs text-gray-500">
          {(t.replies_count ?? 0) > 0 && <span className="inline-flex items-center gap-0.5" title="Messages"><MessageSquare className="h-3.5 w-3.5" aria-hidden />{t.replies_count}</span>}
          {timeAgo(t.last_activity_at ?? t.created_at)}
        </span>
      </span>
    ) },
  ]

  const stat = (label: string, value: number | undefined, view: TicketView, tone = 'text-gray-900') => (
    <button type="button" onClick={() => setTab(view)}
            className={`rounded-xl border bg-white px-4 py-3 text-left transition-colors hover:border-primary-300 ${tab === view ? 'border-primary-500 ring-1 ring-primary-500' : 'border-gray-200'}`}>
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value ?? '–'}</p>
    </button>
  )

  const tabs: Array<readonly [Tab, string]> = [['mine', 'My tickets'], ['unassigned', 'Unassigned'], ['open', 'All open'], ['overdue', 'Late'], ['done', 'Resolved'], ['overview', 'Overview']]
  const empty: Record<TicketView, string> = {
    mine: 'Nothing on your desk. Pick one up from Unassigned.', unassigned: 'Every ticket has someone on it.', open: 'No open tickets.',
    overdue: 'Nothing is late.', done: 'No resolved tickets yet.', all: 'No tickets yet.',
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Support desk</h1>
          <p className="text-sm text-gray-500">Customer problems and staff requests, answered on time.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {can('manage', 'support') && <Button variant="secondary" icon={<Settings2 className="h-4 w-4" />} onClick={() => setSettingsOpen(true)}>Desk settings</Button>}
          {can('create', 'support') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New ticket</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat('On my desk', s?.mine, 'mine')}
        {stat('Unassigned', s?.unassigned, 'unassigned', s?.unassigned ? 'text-amber-600' : 'text-gray-900')}
        {stat('Late', s?.overdue, 'overdue', s?.overdue ? 'text-red-600' : 'text-gray-900')}
        {stat('All open', s?.open, 'open')}
      </div>

      <Tabs label="Which tickets" value={tab} onChange={setTab} tabs={tabs} />

      {tab === 'overview' ? <SupportOverview /> : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="w-full sm:w-72">
              <Input aria-label="Search tickets" placeholder="Number, subject, name or phone" leftIcon={<Search className="h-4 w-4" />} value={search}
                     onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
            </div>
            <div className="w-full sm:w-40"><Select aria-label="Priority" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1) }}
                    options={[{ value: '', label: 'Any priority' }, ...ticketPriorities]} /></div>
            <div className="w-full sm:w-48"><Select aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }}
                    options={[{ value: '', label: 'All categories' }, ...(categories.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))]} /></div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white">
            <Table columns={columns} data={list.data?.data ?? []} keyExtractor={(t) => t.id} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()}
                   onRowClick={(t) => navigate(`/app/support/${t.id}`)} rowLabel={(t) => `Open ticket ${t.number}`}
                   emptyMessage={term || priority || category ? 'No tickets match these filters.' : empty[tab as TicketView]} />
            {list.data && list.data.meta.last_page > 1 && (
              <div className="border-t border-gray-100 px-4 py-3"><Pagination page={page} total={list.data.meta.total} perPage={list.data.meta.per_page} onChange={setPage} /></div>
            )}
          </div>
        </>
      )}

      <TicketFormModal open={creating} onClose={() => setCreating(false)} onOpened={(t) => navigate(`/app/support/${t.id}`)} />
      {settingsOpen && <SupportSettingsModal open onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}

function SupportOverview() {
  const { data: s, isLoading, error, refetch } = useQuery({ queryKey: ['support-summary'], queryFn: supportApi.summary })
  if (isLoading) return <PageSpinner />
  if (error || !s) return <ErrorState error={error} title="Could not load the overview." onRetry={() => refetch()} />
  const maxCat = Math.max(1, ...s.by_category.map((c) => c.open))

  const figure = (label: string, value: string, hint: string) => (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{hint}</p>
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figure('First answer', minutesLabel(s.first_response_mins), 'Average, tickets of the last 30 days')}
        {figure('Time to resolve', minutesLabel(s.resolution_mins), 'Average, resolved in the last 30 days')}
        {figure('Resolved on time', s.on_time_rate === null ? '—' : `${s.on_time_rate}%`, 'Before the answer-by time, last 30 days')}
        {figure('This week', `${s.created_7d} in · ${s.resolved_7d} out`, 'New tickets and resolved tickets, 7 days')}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">Who has what</h2>
          {s.by_agent.length === 0 ? <p className="px-4 py-6 text-sm text-gray-500">No open tickets.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="px-4 py-2 font-medium">Person</th><th className="px-2 py-2 text-right font-medium">Open</th><th className="px-2 py-2 text-right font-medium">Late</th><th className="px-4 py-2 text-right font-medium">Resolved, 30 days</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {s.by_agent.map((a, i) => (
                  <tr key={a.user?.id ?? `none-${i}`}>
                    <td className="px-4 py-2.5">{a.user ? <span className="flex items-center gap-2"><Avatar person={a.user} />{personName(a.user)}</span> : <span className="text-amber-600">Nobody yet</span>}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{a.open}</td>
                    <td className={`px-2 py-2.5 text-right tabular-nums ${a.overdue ? 'font-semibold text-red-600' : 'text-gray-500'}`}>{a.overdue}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-gray-500">{a.resolved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">Open tickets by category</h2>
          {s.by_category.length === 0 ? <p className="px-4 py-6 text-sm text-gray-500">No open tickets.</p> : (
            <ul className="space-y-3 px-4 py-4">
              {s.by_category.map((c) => (
                <li key={c.name}>
                  <div className="mb-1 flex justify-between text-sm"><span className="text-gray-700">{c.name}</span><span className="tabular-nums text-gray-500">{c.open}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary-500" style={{ width: `${(100 * c.open) / maxCat}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
            {ticketPriorities.map((p) => <span key={p.value}>{p.label}: <span className="font-semibold tabular-nums text-gray-800">{s.by_priority[p.value]}</span></span>)}
          </div>
        </section>
      </div>
    </div>
  )
}

export function TicketFormModal({ open, onClose, onOpened, customer: presetCustomer }: {
  open: boolean; onClose: () => void; onOpened?: (t: Ticket) => void; customer?: Customer | null
}) {
  const qc = useQueryClient()
  const team = useTeam()
  const categories = useQuery({ queryKey: ['ticket-categories'], queryFn: supportApi.categories, enabled: open })
  const blank = { subject: '', description: '', priority: 'normal' as TicketPriority, channel: 'phone', category_id: '', contact_name: '', contact_phone: '', contact_email: '', kind: 'customer' as 'customer' | 'internal' }
  const [f, setF] = useState(blank)
  const [customer, setCustomer] = useState<Customer | null>(presetCustomer ?? null)
  const [order, setOrder] = useState<Order | null>(null)
  const [assignee, setAssignee] = useState<number | null>(null)
  const [requester, setRequester] = useState<number | null>(null)

  useEffect(() => {
    if (open) { setF(blank); setCustomer(presetCustomer ?? null); setOrder(null); setAssignee(null); setRequester(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const internal = f.kind === 'internal'
  const save = useMutation({
    mutationFn: () => {
      const body: TicketInput = {
        kind: f.kind, subject: f.subject.trim(), description: f.description.trim() || null, priority: f.priority,
        category_id: f.category_id ? Number(f.category_id) : null, assignee_id: assignee,
      }
      if (internal) Object.assign(body, { requester_id: requester })
      else Object.assign(body, {
        channel: f.channel, customer_id: customer?.id ?? null, order_id: order?.id ?? null,
        contact_name: f.contact_name.trim() || customer?.name || null, contact_phone: f.contact_phone.trim() || customer?.phone || null,
        contact_email: f.contact_email.trim() || customer?.email || null,
      })
      return supportApi.open(body)
    },
    onSuccess: (r) => {
      toast.success(r.message)
      qc.invalidateQueries({ queryKey: ['tickets'] }); qc.invalidateQueries({ queryKey: ['support-summary'] })
      onClose(); onOpened?.(r.data)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const cats = (categories.data ?? []).filter((c) => c.internal === internal)

  return (
    <Modal open={open} onClose={onClose} title="New ticket" size="xl"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.subject.trim()} loading={save.isPending} onClick={() => save.mutate()}>Open ticket</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Tabs label="Who it is from" value={f.kind} onChange={(k) => setF({ ...f, kind: k, category_id: '' })}
                tabs={[['customer', 'A customer'], ['internal', 'A staff member']] as const} />
        </div>
        <div className="sm:col-span-2"><Input label="What is the problem? *" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. Parcel not delivered after 5 days" autoFocus /></div>
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="ticket-desc">Details</label>
          <textarea id="ticket-desc" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={textareaCls}
                    placeholder="What they said, what they already tried, order or invoice numbers." />
        </div>
        {internal ? (
          <PersonSelect label="Staff member" value={requester} onChange={setRequester} team={team} placeholder="Me" />
        ) : (
          <>
            <AsyncCombobox<Customer> label="Customer" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={(c) => { setCustomer(c); setOrder(null) }}
                                     getLabel={(c) => c.name} getDescription={(c) => c.phone} nullLabel="Not a saved customer" />
            <AsyncCombobox<Order> label="Order" endpoint="/orders" placeholder="Search order number…" value={order} onChange={setOrder} getLabel={(o) => o.number}
                                  params={customer ? { customer_id: customer.id } : undefined} nullLabel="No order" />
            {!customer && (
              <>
                <Input label="Name" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} />
                <Input label="Phone" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} />
              </>
            )}
            <Select label="How they reached us" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} options={ticketChannels} />
          </>
        )}
        <Select label="Category" value={f.category_id} placeholder="No category" onChange={(e) => setF({ ...f, category_id: e.target.value })}
                options={cats.map((c) => ({ value: String(c.id), label: c.sla_hours ? `${c.name} (${c.sla_hours}h)` : c.name }))} />
        <Select label="Priority" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TicketPriority })} options={ticketPriorities} />
        <PersonSelect label="Who handles it" value={assignee} onChange={setAssignee} team={team} placeholder="Category's person, or leave open" />
      </div>
    </Modal>
  )
}

export function TicketDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const team = useTeam()
  const [body, setBody] = useState('')
  const [note, setNote] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const { data: t, isLoading, error, refetch } = useQuery({ queryKey: ['ticket', id], queryFn: () => supportApi.ticket(id!) })
  const categories = useQuery({ queryKey: ['ticket-categories'], queryFn: supportApi.categories, staleTime: 60_000 })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['ticket', id] }); qc.invalidateQueries({ queryKey: ['tickets'] }); qc.invalidateQueries({ queryKey: ['support-summary'] }) }
  const onErr = (e: unknown) => toast.error(getErrorMessage(e))

  const update = useMutation({ mutationFn: (b: TicketInput) => supportApi.update(Number(id), b), onSuccess: refresh, onError: onErr })
  const send = useMutation({
    mutationFn: (andStatus?: TicketStatus) => supportApi.message(Number(id), body.trim(), note).then(() => andStatus && supportApi.update(Number(id), { status: andStatus })),
    onSuccess: () => { setBody(''); refresh() }, onError: onErr,
  })
  const remove = useMutation({ mutationFn: () => supportApi.remove(Number(id)), onSuccess: () => { toast.success('Ticket deleted.'); refresh(); navigate('/app/support') }, onError: onErr })

  if (isLoading) return <PageSpinner />
  if (error || !t) return <ErrorState error={error} title="Could not load this ticket." onRetry={() => refetch()} />

  const editable = can('edit', 'support')
  const done = t.status === 'resolved' || t.status === 'closed'
  const cats = (categories.data ?? []).filter((c) => c.internal === (t.kind === 'internal'))
  const who = t.kind === 'internal' ? personName(t.requester) || t.contact_name : t.customer?.name || t.contact_name
  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm"><dt className="text-gray-500">{label}</dt><dd className="min-w-0 truncate text-right text-gray-900">{value}</dd></div>
  )

  return (
    <div className="space-y-5">
      <div>
        <Link to="/app/support" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft className="h-4 w-4" aria-hidden />Support desk</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-gray-900">{t.subject}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500">
              <span className="font-mono">{t.number}</span><TicketStatusBadge status={t.status} /><TicketPriorityMark priority={t.priority} />
              <span>{channelLabel(t.channel)}{who ? ` · ${who}` : ''}</span>
            </p>
          </div>
          {editable && (
            <div className="flex shrink-0 gap-2">
              {done
                ? <Button variant="secondary" onClick={() => update.mutate({ status: 'open' })} loading={update.isPending}>Reopen</Button>
                : <Button icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => update.mutate({ status: 'resolved' })} loading={update.isPending}>Resolve</Button>}
              {can('delete', 'support') && <Button variant="ghost" aria-label="Delete ticket" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)} />}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0 space-y-4">
          {t.description && (
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="mb-1 text-xs font-medium text-gray-500">What they reported</p>
              <p className="whitespace-pre-wrap text-sm text-gray-800">{t.description}</p>
            </div>
          )}

          <ol className="space-y-3" aria-label="Conversation">
            {t.messages.map((m) => m.kind === 'event' ? (
              <li key={m.id} className="flex items-center gap-2 px-1 text-xs text-gray-500">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden /><span><span className="font-medium text-gray-700">{personName(m.user) || 'System'}</span> {m.body.charAt(0).toLowerCase() + m.body.slice(1)}</span>
                <span className="ml-auto shrink-0" title={new Date(m.created_at).toLocaleString()}>{timeAgo(m.created_at)}</span>
              </li>
            ) : (
              <li key={m.id} className={`rounded-xl border p-4 ${m.kind === 'note' ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-white'}`}>
                <div className="mb-1.5 flex items-center gap-2 text-xs">
                  <Avatar person={m.user} /><span className="font-medium text-gray-900">{personName(m.user)}</span>
                  {m.kind === 'note' && <span className="inline-flex items-center gap-1 font-medium text-amber-700"><Lock className="h-3 w-3" aria-hidden />Internal note</span>}
                  <span className="ml-auto text-gray-400" title={new Date(m.created_at).toLocaleString()}>{timeAgo(m.created_at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-gray-800">{m.body}</p>
              </li>
            ))}
          </ol>

          {editable && t.status !== 'closed' && (
            <div className={`rounded-xl border p-3 ${note ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'}`}>
              <div className="mb-2 inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm" role="group" aria-label="Message type">
                <button type="button" aria-pressed={!note} onClick={() => setNote(false)} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 ${!note ? 'bg-gray-900 text-white' : 'text-gray-600'}`}>
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden />{t.kind === 'internal' ? 'Reply to them' : 'Reply to customer'}
                </button>
                <button type="button" aria-pressed={note} onClick={() => setNote(true)} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 ${note ? 'bg-amber-500 text-white' : 'text-gray-600'}`}>
                  <StickyNote className="h-3.5 w-3.5" aria-hidden />Internal note
                </button>
              </div>
              <label htmlFor="ticket-reply" className="sr-only">{note ? 'Internal note' : 'Reply'}</label>
              <textarea id="ticket-reply" rows={4} value={body} onChange={(e) => setBody(e.target.value)} className={`${textareaCls} bg-white`}
                        placeholder={note ? 'Only your team sees this.' : t.kind === 'internal' ? 'They see this under My requests.' : 'What you told the customer (call, message or email).'} />
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {!note && !done && (
                  <>
                    <Button variant="secondary" size="sm" disabled={!body.trim()} loading={send.isPending} onClick={() => send.mutate('pending')}>Send, wait for reply</Button>
                    <Button variant="secondary" size="sm" disabled={!body.trim()} loading={send.isPending} onClick={() => send.mutate('resolved')}>Send and resolve</Button>
                  </>
                )}
                <Button size="sm" disabled={!body.trim()} loading={send.isPending} onClick={() => send.mutate(undefined)}>{note ? 'Save note' : 'Send reply'}</Button>
              </div>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            <Select label="Status" value={t.status} disabled={!editable} onChange={(e) => update.mutate({ status: e.target.value as TicketStatus })} options={ticketStatuses} />
            <Select label="Priority" value={t.priority} disabled={!editable} onChange={(e) => update.mutate({ priority: e.target.value as TicketPriority })} options={ticketPriorities} />
            <Select label="Category" value={t.category_id ? String(t.category_id) : ''} disabled={!editable} placeholder="No category"
                    onChange={(e) => update.mutate({ category_id: e.target.value ? Number(e.target.value) : null })}
                    options={cats.map((c) => ({ value: String(c.id), label: c.name }))} />
            {editable
              ? <PersonSelect label="Handled by" value={t.assignee_id} onChange={(v) => update.mutate({ assignee_id: v })} team={team} />
              : <div><p className="mb-1 text-sm font-medium text-gray-700">Handled by</p><p className="text-sm">{personName(t.assignee) || 'Nobody yet'}</p></div>}
            <div className="rounded-lg bg-gray-50 px-3 py-2">
              <p className="text-xs text-gray-500">Answer by</p>
              <p className="text-sm"><AnswerBy dueAt={t.due_at} status={t.status} />{t.due_at && <span className="ml-1.5 text-xs text-gray-500">{new Date(t.due_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}</p>
            </div>
          </div>

          <dl className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white px-4 py-2">
            {t.customer && fact('Customer', <Link to={`/app/customers/${t.customer.id}`} className="text-primary-600 hover:underline">{t.customer.name}</Link>)}
            {t.requester && fact('Staff member', personName(t.requester))}
            {(t.contact_phone || t.customer?.phone) && fact('Phone', <a href={`tel:${t.contact_phone || t.customer?.phone}`} className="text-primary-600 hover:underline">{t.contact_phone || t.customer?.phone}</a>)}
            {t.contact_email && fact('Email', <a href={`mailto:${t.contact_email}`} className="text-primary-600 hover:underline">{t.contact_email}</a>)}
            {t.order && fact('Order', <Link to={`/app/orders/${t.order.id}`} className="text-primary-600 hover:underline">{t.order.number}</Link>)}
            {t.branch && fact('Branch', t.branch.name)}
            {fact('Opened', `${formatDate(t.created_at)}${t.creator ? ` by ${personName(t.creator)}` : ''}`)}
            {fact('First answer', t.first_response_at ? timeAgo(t.first_response_at) : <span className="text-amber-600">Not yet</span>)}
            {t.resolved_at && fact('Resolved', formatDate(t.resolved_at))}
          </dl>

          {t.customer_tickets.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="mb-2 text-sm font-semibold text-gray-900">Earlier tickets from {t.customer?.name}</p>
              <ul className="space-y-1.5">
                {t.customer_tickets.map((o) => (
                  <li key={o.id}><Link to={`/app/support/${o.id}`} className="flex items-center justify-between gap-2 text-sm hover:text-primary-600">
                    <span className="truncate">{o.subject}</span><TicketStatusBadge status={o.status} />
                  </Link></li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog open={deleting} title={`Delete ticket ${t.number}?`} confirmLabel="Delete ticket" variant="danger" loading={remove.isPending}
                     onConfirm={() => remove.mutate()} onClose={() => setDeleting(false)}>
        The conversation and notes go with it. Resolving keeps the history instead.
      </ConfirmDialog>
    </div>
  )
}
