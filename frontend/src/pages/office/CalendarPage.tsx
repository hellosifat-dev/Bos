import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, MapPin, Plus, Trash2 } from 'lucide-react'
import { isoDate, officeApi, personName, type CalendarItem, type EventInput } from '@/api/office'
import { useAuthStore } from '@/stores/authStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage } from '@/utils/format'
import { PeoplePicker, useTeam } from './officeUi'

type EventItem = Extract<CalendarItem, { type: 'event' }>

const chip: Record<CalendarItem['type'], string> = {
  event: 'bg-primary-50 text-primary-800 border-primary-200',
  holiday: 'bg-rose-50 text-rose-800 border-rose-200',
  leave: 'bg-amber-50 text-amber-900 border-amber-200',
  task: 'bg-gray-50 text-gray-700 border-gray-200',
}
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function CalendarPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [tab, setTab] = useState<'month' | 'holidays'>('month')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [open, setOpen] = useState<EventItem | null>(null)
  const [form, setForm] = useState<{ event?: EventItem; date?: string } | null>(null)

  // Six weeks starting on the Monday on or before the 1st.
  const days = useMemo(() => {
    const start = new Date(month); start.setDate(1 - ((month.getDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [month])
  const from = isoDate(days[0]); const to = isoDate(days[41])
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['calendar', from, to], queryFn: () => officeApi.calendar(from, to), enabled: tab === 'month' })

  const byDay = useMemo(() => {
    const map: Record<string, CalendarItem[]> = {}
    for (const item of data ?? []) {
      // Timed events fall on their local day; all-day items, leave and holidays carry plain dates.
      const timed = item.type === 'event' && !item.all_day
      const day = (v: string) => (timed ? new Date(new Date(v).setHours(0, 0, 0, 0)) : new Date(`${v.slice(0, 10)}T00:00:00`))
      const s = day(item.start); const e = day(item.end)
      for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) (map[isoDate(d)] ??= []).push(item)
    }
    const order = { holiday: 0, leave: 1, event: 2, task: 3 }
    Object.values(map).forEach((l) => l.sort((a, b) => order[a.type] - order[b.type] || a.start.localeCompare(b.start)))
    return map
  }, [data])

  const todayIso = isoDate(new Date())
  const label = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const openItem = (item: CalendarItem) => {
    if (item.type === 'event') setOpen(item)
    else if (item.type === 'task') navigate(`/app/tasks/${item.id}`)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Calendar</h1>
          <p className="text-sm text-gray-500">Meetings, holidays, who is on leave and your task deadlines.</p>
        </div>
        {can('create', 'calendar') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({})}>New meeting</Button>}
      </div>
      <Tabs label="Calendar view" value={tab} onChange={setTab} tabs={[['month', 'Month'], ['holidays', 'Holidays']] as const} />

      {tab === 'holidays' ? <HolidaysPanel /> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" aria-label="Previous month" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => shift(-1)} />
              <h2 className="min-w-40 text-center text-lg font-semibold text-gray-900">{label}</h2>
              <Button variant="ghost" size="sm" aria-label="Next month" icon={<ChevronRight className="h-4 w-4" />} onClick={() => shift(1)} />
              <Button variant="secondary" size="sm" className="ml-2" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}>Today</Button>
            </div>
            <ul className="flex flex-wrap gap-3 text-xs text-gray-600">
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-primary-200 bg-primary-50" aria-hidden />Meeting</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-rose-200 bg-rose-50" aria-hidden />Holiday</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-amber-200 bg-amber-50" aria-hidden />Leave</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-gray-200 bg-gray-50" aria-hidden />My deadline</li>
            </ul>
          </div>
          {isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load the calendar." onRetry={() => refetch()} /> : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
              <div className="grid min-w-[760px] grid-cols-7">
                {WEEKDAYS.map((w) => <div key={w} className="border-b border-gray-200 bg-gray-50 px-2 py-2 text-xs font-medium text-gray-500">{w}</div>)}
                {days.map((d) => {
                  const iso = isoDate(d)
                  const items = byDay[iso] ?? []
                  const inMonth = d.getMonth() === month.getMonth()
                  const holiday = items.some((i) => i.type === 'holiday')
                  return (
                    <div key={iso} className={`min-h-28 border-b border-r border-gray-100 p-1.5 ${inMonth ? '' : 'bg-gray-50/70'} ${holiday ? 'bg-rose-50/40' : ''}`}>
                      <div className="flex items-center justify-between">
                        <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${iso === todayIso ? 'bg-primary-600 font-semibold text-white' : inMonth ? 'text-gray-800' : 'text-gray-400'}`}>{d.getDate()}</span>
                        {can('create', 'calendar') && <button type="button" onClick={() => setForm({ date: iso })} className="rounded p-0.5 text-gray-300 hover:bg-gray-100 hover:text-gray-600" aria-label={`New meeting on ${formatDate(iso)}`}><Plus className="h-3.5 w-3.5" /></button>}
                      </div>
                      <ul className="mt-1 space-y-1">
                        {items.slice(0, 4).map((item) => (
                          <li key={`${item.type}-${item.id}`}>
                            <button type="button" onClick={() => openItem(item)} disabled={item.type === 'holiday' || item.type === 'leave'}
                                    className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[11px] font-medium ${chip[item.type]} ${item.type === 'event' || item.type === 'task' ? 'hover:brightness-95' : 'cursor-default'}`}>
                              {item.type === 'event' && !item.all_day && <span className="tabular-nums">{new Date(item.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} </span>}
                              {item.title}
                            </button>
                          </li>
                        ))}
                        {items.length > 4 && <li className="px-1 text-[11px] text-gray-500">{items.length - 4} more</li>}
                      </ul>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </>
      )}

      <EventDetailModal item={open} onClose={() => setOpen(null)} onEdit={(e) => { setOpen(null); setForm({ event: e }) }} />
      <EventFormModal open={!!form} onClose={() => setForm(null)} event={form?.event} date={form?.date} />
    </div>
  )
}

function EventDetailModal({ item, onClose, onEdit }: { item: EventItem | null; onClose: () => void; onEdit: (e: EventItem) => void }) {
  const qc = useQueryClient()
  const { can } = usePermission()
  const me = Number(useAuthStore((s) => s.user?.id))
  const respond = useMutation({
    mutationFn: (r: 'yes' | 'no') => officeApi.respond(item!.id, r),
    onSuccess: () => { toast.success('Answer sent.'); qc.invalidateQueries({ queryKey: ['calendar'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: () => officeApi.deleteEvent(item!.id),
    onSuccess: () => { toast.success('Meeting deleted.'); qc.invalidateQueries({ queryKey: ['calendar'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  if (!item) return null
  const mine = item.created_by === me || can('manage', 'calendar')
  const when = item.all_day
    ? formatDate(item.start) + (item.end.slice(0, 10) !== item.start.slice(0, 10) ? ` to ${formatDate(item.end)}` : '')
    : `${new Date(item.start).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} to ${new Date(item.end).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  const answer = { yes: 'Going', no: 'Not going', pending: 'No answer' }

  return (
    <Modal open onClose={onClose} title={item.title} subtitle={when} size="lg"
           footer={<>
             {mine && <Button variant="ghost" className="mr-auto" icon={<Trash2 className="h-4 w-4" />} loading={remove.isPending} onClick={() => remove.mutate()}>Delete</Button>}
             {item.my_response && <><Button variant="secondary" loading={respond.isPending && respond.variables === 'no'} onClick={() => respond.mutate('no')}>Can't go</Button>
               <Button loading={respond.isPending && respond.variables === 'yes'} onClick={() => respond.mutate('yes')}>I'll be there</Button></>}
             {mine && <Button variant="secondary" onClick={() => onEdit(item)}>Edit</Button>}
           </>}>
      <div className="space-y-4 text-sm">
        {item.location && <p className="flex items-center gap-2 text-gray-700"><MapPin className="h-4 w-4 text-gray-400" aria-hidden />{item.location}</p>}
        {item.description && <p className="whitespace-pre-line text-gray-700">{item.description}</p>}
        {item.my_response && <p className="text-gray-600">Your answer: <span className="font-medium text-gray-900">{answer[item.my_response]}</span></p>}
        <div>
          <p className="font-medium text-gray-900">{item.attendees.length ? `Invited (${item.attendees.length})` : 'Open to everyone'}</p>
          <ul className="mt-2 space-y-1">
            {item.attendees.map((a) => (
              <li key={a.id} className="flex justify-between text-gray-700"><span>{personName(a)}</span>
                <span className={a.response === 'yes' ? 'text-green-700' : a.response === 'no' ? 'text-red-600' : 'text-gray-400'}>{answer[a.response]}</span></li>
            ))}
          </ul>
        </div>
        {item.creator && <p className="text-xs text-gray-500">Set up by {personName(item.creator)}</p>}
      </div>
    </Modal>
  )
}

function EventFormModal({ open, onClose, event, date }: { open: boolean; onClose: () => void; event?: EventItem; date?: string }) {
  const qc = useQueryClient()
  const team = useTeam()
  const blank = (d: string) => ({ title: '', description: '', kind: 'meeting' as EventInput['kind'], date: d, start: '10:00', end: '11:00', endDate: d, all_day: false, location: '', attendee_ids: [] as number[] })
  const [f, setF] = useState(blank(isoDate(new Date())))
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) {
      setF(event ? {
        title: event.title, description: event.description ?? '', kind: event.kind, date: event.start.slice(0, 10), endDate: event.end.slice(0, 10), all_day: event.all_day,
        start: event.all_day ? '10:00' : new Date(event.start).toTimeString().slice(0, 5), end: event.all_day ? '11:00' : new Date(event.end).toTimeString().slice(0, 5),
        location: event.location ?? '', attendee_ids: event.attendees.map((a) => a.id),
      } : blank(date ?? isoDate(new Date())))
    }
  }
  const save = useMutation({
    mutationFn: () => officeApi.saveEvent({
      title: f.title, description: f.description || undefined, kind: f.kind, all_day: f.all_day, location: f.location || undefined, attendee_ids: f.attendee_ids,
      // Timed events travel as UTC instants; all-day ones stay plain calendar dates.
      starts_at: f.all_day ? `${f.date} 00:00` : new Date(`${f.date}T${f.start}`).toISOString(),
      ends_at: f.all_day ? `${f.endDate || f.date} 23:59` : new Date(`${f.date}T${f.end}`).toISOString(),
    }, event?.id),
    onSuccess: () => { toast.success(event ? 'Meeting saved.' : f.attendee_ids.length ? 'Meeting set. Invitations sent.' : 'Added to the calendar.'); qc.invalidateQueries({ queryKey: ['calendar'] }); onClose() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title={event ? 'Edit meeting' : 'New meeting or event'} size="xl"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.title.trim()} loading={save.isPending} onClick={() => save.mutate()}>{event ? 'Save' : f.attendee_ids.length ? 'Send invitations' : 'Add to calendar'}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="Title *" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Monthly sales review" autoFocus /></div>
        <Select label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as EventInput['kind'] })}
                options={[{ value: 'meeting', label: 'Meeting' }, { value: 'event', label: 'Company event' }, { value: 'reminder', label: 'Reminder' }]} />
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700"><input type="checkbox" className="rounded border-gray-300" checked={f.all_day} onChange={(e) => setF({ ...f, all_day: e.target.checked })} /> All day</label>
        <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} />
        {f.all_day ? <Input label="Until" type="date" value={f.endDate} min={f.date} onChange={(e) => setF({ ...f, endDate: e.target.value })} /> : (
          <div className="grid grid-cols-2 gap-2">
            <Input label="From" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            <Input label="To" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </div>
        )}
        <div className="sm:col-span-2"><Input label="Where" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Board room, or a video link" /></div>
        <div className="sm:col-span-2"><PeoplePicker label="Invite" value={f.attendee_ids} onChange={(ids) => setF({ ...f, attendee_ids: ids })} team={team} /></div>
        <p className="-mt-2 text-xs text-gray-500 sm:col-span-2">With nobody invited, everyone sees it on their calendar.</p>
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="ev-desc">Notes</label>
          <textarea id="ev-desc" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20" />
        </div>
      </div>
    </Modal>
  )
}

function HolidaysPanel() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [year, setYear] = useState(new Date().getFullYear())
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['holidays', year], queryFn: () => officeApi.holidays(year) })
  const add = useMutation({
    mutationFn: () => officeApi.saveHoliday({ name, date }),
    onSuccess: () => { toast.success('Holiday added.'); setName(''); setDate(''); qc.invalidateQueries({ queryKey: ['holidays'] }); qc.invalidateQueries({ queryKey: ['calendar'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => officeApi.deleteHoliday(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['holidays'] }); qc.invalidateQueries({ queryKey: ['calendar'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const manage = can('manage', 'calendar')

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <section className="rounded-xl border border-gray-200 bg-white lg:col-span-2">
        <header className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <h2 className="font-semibold text-gray-900">Holidays in {year}</h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" aria-label="Previous year" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => setYear(year - 1)} />
            <Button variant="ghost" size="sm" aria-label="Next year" icon={<ChevronRight className="h-4 w-4" />} onClick={() => setYear(year + 1)} />
          </div>
        </header>
        {isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load holidays." onRetry={() => refetch()} /> : (
          <ul className="divide-y divide-gray-100">
            {(data ?? []).length === 0 && <li className="px-4 py-8 text-center text-sm text-gray-500">No holidays set for {year}.</li>}
            {(data ?? []).map((h) => (
              <li key={h.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span><span className="inline-block w-36 tabular-nums text-gray-500">{new Date(`${h.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span className="font-medium text-gray-900">{h.name}</span></span>
                {manage && <button type="button" className="text-gray-300 hover:text-red-600" aria-label={`Remove ${h.name}`} onClick={() => remove.mutate(h.id)}><Trash2 className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {manage && (
        <form className="space-y-3 self-start rounded-xl border border-gray-200 bg-white p-4" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
          <h2 className="font-semibold text-gray-900">Add a holiday</h2>
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Victory Day" />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button type="submit" disabled={!name.trim() || !date} loading={add.isPending}>Add holiday</Button>
          <p className="text-xs text-gray-500">Holidays show on everyone's calendar and are skipped when a roster week is copied.</p>
        </form>
      )}
    </div>
  )
}
