import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { CalendarDays, ChevronLeft, ChevronRight, Phone, Plus, Settings2, Trash2 } from 'lucide-react'
import apiClient from '@/api/client'
import {
  appointmentStatuses, appointmentsApi, personName,
  type Appointment, type AppointmentDay, type AppointmentInput, type AppointmentStatus,
} from '@/api/restaurant'
import type { Person } from '@/api/crm'
import { paymentMethods, type Customer } from '@/api/sales'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage, money } from '@/utils/format'
import { useTeam } from '../office/officeUi'

interface Service { id: number; name: string; sell_price: string; duration_minutes: number | null }

const SLOT = 30          // minutes per row
const ROW = 44           // px per row

const tone: Record<AppointmentStatus, string> = {
  booked: 'border-primary-300 bg-primary-50 text-primary-900',
  confirmed: 'border-indigo-300 bg-indigo-50 text-indigo-900',
  arrived: 'border-amber-300 bg-amber-50 text-amber-900',
  completed: 'border-green-300 bg-green-50 text-green-900',
  no_show: 'border-gray-300 bg-gray-100 text-gray-500 line-through',
  cancelled: 'border-gray-200 bg-white text-gray-400 line-through',
}
const statusLabel = Object.fromEntries(appointmentStatuses.map((s) => [s.value, s.label])) as Record<AppointmentStatus, string>

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const minutesOfDay = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes() }
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const label = (m: number) => new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const who = (a: Appointment) => a.customer?.name ?? a.contact_name ?? 'Walk-in'

/** The front desk's day: one column per staff member, bookings placed on the clock. */
export function AppointmentsPage() {
  const { can } = usePermission()
  const [params, setParams] = useSearchParams()
  const date = params.get('date') || localDate()
  const setDate = (d: string) => setParams((p) => { p.set('date', d); return p }, { replace: true })
  const shift = (days: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); setDate(localDate(d)) }

  const [booking, setBooking] = useState<Partial<AppointmentInput> | null>(null)
  const [viewing, setViewing] = useState<Appointment | null>(null)
  const [settings, setSettings] = useState(false)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['appointments-day', date], queryFn: () => appointmentsApi.day(date), placeholderData: keepPreviousData, refetchInterval: 60_000 })

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load bookings." onRetry={() => refetch()} />

  const today = date === localDate()
  const heading = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Appointments</h1>
          <p className="text-sm text-gray-500">
            {data.summary.bookings} {data.summary.bookings === 1 ? 'booking' : 'bookings'}, {data.summary.completed} paid
            {data.summary.no_show ? `, ${data.summary.no_show} no-show` : ''}, {money(data.summary.expected)} expected.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('manage', 'appointments') && <Button variant="secondary" icon={<Settings2 className="h-4 w-4" />} onClick={() => setSettings(true)}>Booking settings</Button>}
          {can('create', 'appointments') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setBooking({ starts_at: undefined })}>New booking</Button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" aria-label="Previous day" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => shift(-1)} />
        <Button variant="secondary" size="sm" disabled={today} onClick={() => setDate(localDate())}>Today</Button>
        <Button variant="secondary" size="sm" aria-label="Next day" icon={<ChevronRight className="h-4 w-4" />} onClick={() => shift(1)} />
        <h2 className="ml-1 font-semibold text-gray-900">{heading}</h2>
        <label className="ml-auto inline-flex items-center gap-2 text-sm text-gray-600">
          <CalendarDays className="h-4 w-4" aria-hidden />
          <input type="date" aria-label="Pick a day" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1 text-sm" />
        </label>
      </div>

      <DayGrid day={data} today={today} canBook={can('create', 'appointments')}
               onPick={setViewing}
               onEmpty={(staffId, minutes) => {
                 const d = new Date(`${date}T00:00:00`); d.setMinutes(minutes)
                 setBooking({ staff_id: staffId, starts_at: d.toISOString() })
               }} />

      {booking && <BookingModal day={data} initial={booking} onClose={() => setBooking(null)} />}
      {viewing && <AppointmentModal appointment={viewing} day={data} onClose={() => setViewing(null)} />}
      {settings && <BookingSettingsModal onClose={() => setSettings(false)} />}
    </div>
  )
}

function DayGrid({ day, today, canBook, onPick, onEmpty }: {
  day: AppointmentDay; today: boolean; canBook: boolean; onPick: (a: Appointment) => void; onEmpty: (staffId: number | null, minutes: number) => void
}) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])

  // Stretch the day if a booking falls outside opening hours.
  const starts = day.appointments.map((a) => minutesOfDay(a.starts_at))
  const ends = day.appointments.map((a) => minutesOfDay(a.ends_at) || 24 * 60)
  const open = Math.floor(Math.min(toMinutes(day.opens), ...starts) / SLOT) * SLOT
  const close = Math.ceil(Math.max(toMinutes(day.closes), ...ends) / SLOT) * SLOT
  const rows = Math.max(1, (close - open) / SLOT)

  const unassigned = day.appointments.some((a) => !a.staff_id)
  const columns: Array<{ id: number | null; name: string }> = [
    ...day.staff.map((s) => ({ id: s.id, name: personName(s) })),
    ...(unassigned ? [{ id: null, name: 'Anyone' }] : []),
  ]
  const nowMin = now.getHours() * 60 + now.getMinutes()

  if (columns.length === 0) {
    return <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">No one takes bookings yet. Pick your staff in Booking settings.</div>
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
      <div className="grid" style={{ gridTemplateColumns: `4.5rem repeat(${columns.length}, minmax(11rem, 1fr))`, minWidth: `${4.5 + columns.length * 11}rem` }}>
        <div className="sticky left-0 z-20 border-b border-r bg-gray-50" />
        {columns.map((c) => <div key={c.id ?? 'any'} className="truncate border-b border-r px-3 py-2 text-sm font-semibold text-gray-900 last:border-r-0">{c.name}</div>)}

        <div className="sticky left-0 z-10 border-r bg-white">
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} className="border-b border-gray-100 pr-2 text-right text-xs text-gray-400" style={{ height: ROW }}>
              {(open + r * SLOT) % 60 === 0 ? label(open + r * SLOT) : ''}
            </div>
          ))}
        </div>

        {columns.map((c) => (
          <div key={c.id ?? 'any'} className="relative border-r last:border-r-0" style={{ height: rows * ROW }}>
            {Array.from({ length: rows }, (_, r) => (
              <button key={r} type="button" disabled={!canBook} tabIndex={-1} aria-hidden
                      onClick={() => onEmpty(c.id, open + r * SLOT)}
                      className={`block w-full border-b ${(open + r * SLOT) % 60 === 0 ? 'border-gray-100' : 'border-dashed border-gray-100'} ${canBook ? 'hover:bg-primary-50/50' : ''}`}
                      style={{ height: ROW }} />
            ))}
            {today && nowMin >= open && nowMin <= close && (
              <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: ((nowMin - open) / SLOT) * ROW }} />
            )}
            {day.appointments.filter((a) => (a.staff_id ?? null) === c.id).map((a) => {
              const top = ((minutesOfDay(a.starts_at) - open) / SLOT) * ROW
              const height = Math.max(ROW * 0.75, ((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60_000 / SLOT) * ROW - 3)
              return (
                <button key={a.id} type="button" onClick={() => onPick(a)}
                        className={`absolute inset-x-1 z-[5] overflow-hidden rounded-lg border px-2 py-1 text-left text-xs shadow-sm hover:z-20 focus:z-20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${tone[a.status]}`}
                        style={{ top: top + 1, height }}>
                  <span className="block truncate font-semibold">{who(a)}</span>
                  <span className="block truncate">{clock(a.starts_at)} {a.service?.name}</span>
                  {height > ROW * 1.4 && <span className="block truncate opacity-75">{statusLabel[a.status]}</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function useServices() {
  return useQuery({
    queryKey: ['services'],
    queryFn: () => apiClient.get('/products', { params: { type: 'service', status: 'active', all: 1 } }).then((r) => r.data.data as Service[]),
    staleTime: 5 * 60_000,
  }).data ?? []
}

const pad = (n: number) => String(n).padStart(2, '0')
const toLocalInput = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }

function BookingModal({ day, initial, appointment, onClose }: { day: AppointmentDay; initial?: Partial<AppointmentInput>; appointment?: Appointment; onClose: () => void }) {
  const qc = useQueryClient()
  const services = useServices()
  const team = useTeam()
  const staffOptions: Person[] = day.staff.length ? day.staff : team
  const [customer, setCustomer] = useState<Customer | null>(appointment?.customer as Customer | null ?? null)
  const [f, setF] = useState({
    product_id: appointment ? String(appointment.product_id) : '',
    staff_id: String(appointment?.staff_id ?? initial?.staff_id ?? ''),
    starts_at: toLocalInput(appointment?.starts_at ?? initial?.starts_at ?? (() => { const d = new Date(`${day.date}T00:00:00`); d.setMinutes(toMinutes(day.opens)); return d.toISOString() })()),
    contact_name: appointment?.contact_name ?? '', contact_phone: appointment?.contact_phone ?? '',
    price: appointment ? String(Number(appointment.price)) : '', notes: appointment?.notes ?? '',
  })
  const service = services.find((s) => String(s.id) === f.product_id)

  const save = useMutation({
    mutationFn: () => {
      const body: AppointmentInput = {
        product_id: Number(f.product_id), staff_id: f.staff_id ? Number(f.staff_id) : null, starts_at: new Date(f.starts_at).toISOString(),
        customer_id: customer?.id ?? null, contact_name: customer ? undefined : f.contact_name.trim() || undefined, contact_phone: customer ? undefined : f.contact_phone.trim() || undefined,
        notes: f.notes.trim() || undefined, ...(f.price !== '' ? { price: Number(f.price) } : {}),
      }
      return appointment ? appointmentsApi.update(appointment.id, body) : appointmentsApi.create(body)
    },
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['appointments-day'] }); toast.success(appointment ? 'Booking updated.' : 'Booked.'); onClose(); void r },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const ready = f.product_id && f.starts_at && (customer || f.contact_name.trim())

  return (
    <Modal open onClose={onClose} title={appointment ? 'Change booking' : 'New booking'} size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>{appointment ? 'Save' : 'Book'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Service" value={f.product_id} placeholder="Pick a service"
                onChange={(e) => setF({ ...f, product_id: e.target.value, price: '' })}
                options={services.map((s) => ({ value: String(s.id), label: `${s.name}${s.duration_minutes ? `, ${s.duration_minutes} min` : ''}` }))} />
        <Select label="With" value={f.staff_id} placeholder="Anyone" onChange={(e) => setF({ ...f, staff_id: e.target.value })}
                options={staffOptions.map((p) => ({ value: String(p.id), label: personName(p) }))} />
        <Input label="Starts" type="datetime-local" value={f.starts_at} onChange={(e) => setF({ ...f, starts_at: e.target.value })}
               hint={service ? `Takes ${service.duration_minutes || 30} minutes.` : undefined} />
        <Input label="Price" type="number" min={0} placeholder={service ? String(Number(service.sell_price)) : ''} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        <div className="sm:col-span-2">
          <AsyncCombobox<Customer> label="Customer" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={setCustomer}
                                   getLabel={(c) => c.name} getDescription={(c) => c.phone} nullLabel="Not a saved customer" />
        </div>
        {!customer && (
          <>
            <Input label="Name" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} />
            <Input label="Phone" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} />
          </>
        )}
        <div className="sm:col-span-2"><Input label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      </div>
    </Modal>
  )
}

function AppointmentModal({ appointment: initial, day, onClose }: { appointment: Appointment; day: AppointmentDay; onClose: () => void }) {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [a, setA] = useState(initial)
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(false)
  const [removing, setRemoving] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['appointments-day'] })
  const status = useMutation({
    mutationFn: (s: AppointmentStatus) => appointmentsApi.update(a.id, { status: s }),
    onSuccess: (r) => { setA(r.data); refresh() }, onError: (e) => toast.error(getErrorMessage(e)),
  })
  const remove = useMutation({ mutationFn: () => appointmentsApi.remove(a.id), onSuccess: () => { refresh(); onClose() }, onError: (e) => toast.error(getErrorMessage(e)) })

  if (editing) return <BookingModal day={day} appointment={a} onClose={onClose} />
  if (paying) return <CheckoutModal appointment={a} onClose={onClose} />

  const actions: Array<[AppointmentStatus, string]> = ({
    booked: [['confirmed', 'Confirm'], ['arrived', 'Arrived'], ['no_show', 'No-show'], ['cancelled', 'Cancel booking']],
    confirmed: [['arrived', 'Arrived'], ['no_show', 'No-show'], ['cancelled', 'Cancel booking']],
    arrived: [['cancelled', 'Cancel booking']],
    no_show: [['booked', 'Book again']],
    cancelled: [['booked', 'Book again']],
    completed: [],
  } as Record<AppointmentStatus, Array<[AppointmentStatus, string]>>)[a.status]
  const live = !['completed', 'cancelled', 'no_show'].includes(a.status)

  return (
    <Modal open onClose={onClose} title={who(a)} subtitle={`${a.service?.name ?? 'Visit'}, ${clock(a.starts_at)} to ${clock(a.ends_at)}`} size="md"
           footer={<>
             {can('delete', 'appointments') && !a.order_id && <Button variant="ghost" className="mr-auto" icon={<Trash2 className="h-4 w-4" />} onClick={() => setRemoving(true)}>Delete</Button>}
             {can('edit', 'appointments') && live && <Button variant="secondary" onClick={() => setEditing(true)}>Change</Button>}
             {can('pay', 'appointments') && live && <Button onClick={() => setPaying(true)}>Take payment</Button>}
           </>}>
      <dl className="space-y-2 text-sm">
        <Row label="Status"><span className={`rounded-full border px-2 py-0.5 text-xs font-medium no-underline ${tone[a.status].replace('line-through', '')}`}>{statusLabel[a.status]}</span></Row>
        <Row label="With">{a.staff ? personName(a.staff) : 'Anyone'}</Row>
        <Row label="Price">{money(a.price)}</Row>
        {(a.customer?.phone || a.contact_phone) && <Row label="Phone"><a className="inline-flex items-center gap-1 text-primary-700 hover:underline" href={`tel:${a.customer?.phone || a.contact_phone}`}><Phone className="h-3.5 w-3.5" aria-hidden />{a.customer?.phone || a.contact_phone}</a></Row>}
        {a.notes && <Row label="Notes">{a.notes}</Row>}
      </dl>
      {can('edit', 'appointments') && actions.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
          {actions.map(([s, text]) => (
            <Button key={s} size="sm" variant={s === 'cancelled' || s === 'no_show' ? 'ghost' : 'secondary'} loading={status.isPending && status.variables === s} onClick={() => status.mutate(s)}>{text}</Button>
          ))}
        </div>
      )}
      <ConfirmDialog open={removing} onClose={() => setRemoving(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} title="Delete this booking?" confirmLabel="Delete" variant="danger">
        It disappears from the day. To keep a record, cancel it instead.
      </ConfirmDialog>
    </Modal>
  )
}

const Row = ({ label: l, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-3"><dt className="text-gray-500">{l}</dt><dd className="text-right text-gray-900">{children}</dd></div>
)

function CheckoutModal({ appointment, onClose }: { appointment: Appointment; onClose: () => void }) {
  const qc = useQueryClient()
  const [price, setPrice] = useState(String(Number(appointment.price)))
  const [extras, setExtras] = useState<Array<{ id: number; name: string; price: number; qty: number }>>([])
  const [picker, setPicker] = useState<{ id: number; name: string; sell_price: string } | null>(null)
  const [discount, setDiscount] = useState('')
  const [method, setMethod] = useState('cash')
  const subtotal = useMemo(() => (Number(price) || 0) + extras.reduce((s, e) => s + e.price * e.qty, 0) - (Number(discount) || 0), [price, extras, discount])

  const pay = useMutation({
    mutationFn: () => appointmentsApi.checkout(appointment.id, {
      price: Number(price) || 0, discount: Number(discount) || 0, method,
      items: extras.map((e) => ({ product_id: e.id, quantity: e.qty })),
    }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['appointments-day'] }); toast.success(`${r.message} Total ${money(r.data.order.total)}.`); onClose() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <Modal open onClose={onClose} title={`Take payment: ${who(appointment)}`} size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={pay.isPending} onClick={() => pay.mutate()}>Take payment</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={appointment.service?.name ?? 'Service'} type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} />
          <Input label="Discount" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </div>
        <div>
          <AsyncCombobox<{ id: number; name: string; sell_price: string }> label="Sell a product too" endpoint="/products" placeholder="Search products…" value={picker}
            params={{ type: 'standard', status: 'active' }} getLabel={(p) => p.name} getDescription={(p) => money(p.sell_price)}
            onChange={(p) => { if (p) { setExtras((x) => x.some((e) => e.id === p.id) ? x.map((e) => e.id === p.id ? { ...e, qty: e.qty + 1 } : e) : [...x, { id: p.id, name: p.name, price: Number(p.sell_price), qty: 1 }]) } setPicker(null) }} />
          {extras.length > 0 && (
            <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {extras.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>{e.qty}× {e.name}</span>
                  <span className="flex items-center gap-2"><span className="tabular-nums">{money(e.price * e.qty)}</span>
                    <button type="button" aria-label={`Remove ${e.name}`} className="rounded p-1 text-gray-400 hover:text-red-600" onClick={() => setExtras((x) => x.filter((y) => y.id !== e.id))}><Trash2 className="h-4 w-4" /></button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} options={paymentMethods} />
        <p className="flex items-baseline justify-between border-t pt-3 text-lg font-semibold text-gray-900"><span>Before tax</span><span className="tabular-nums">{money(Math.max(0, subtotal))}</span></p>
      </div>
    </Modal>
  )
}

function BookingSettingsModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const team = useTeam()
  const { data } = useQuery({ queryKey: ['booking-settings'], queryFn: appointmentsApi.settings })
  const [f, setF] = useState<{ opens: string; closes: string; staff_ids: number[] } | null>(null)
  useEffect(() => { if (data && !f) setF({ opens: data.opens, closes: data.closes, staff_ids: data.picked ? data.staff_ids : [] }) }, [data, f])
  const save = useMutation({
    mutationFn: () => appointmentsApi.saveSettings(f!),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['appointments-day'] }); qc.invalidateQueries({ queryKey: ['booking-settings'] }); toast.success(r.message); onClose() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open onClose={onClose} title="Booking settings" size="md"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f} onClick={() => save.mutate()}>Save</Button></>}>
      {!f ? <PageSpinner /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Opens" type="time" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} />
            <Input label="Closes" type="time" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} />
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-gray-700">Who takes bookings</legend>
            <p className="mb-2 text-xs text-gray-500">Each person gets a column on the day. Leave all unticked to show everyone.</p>
            <div className="max-h-60 space-y-1 overflow-y-auto">
              {team.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary-600" checked={f.staff_ids.includes(p.id)}
                         onChange={(e) => setF({ ...f, staff_ids: e.target.checked ? [...f.staff_ids, p.id] : f.staff_ids.filter((x) => x !== p.id) })} />
                  {personName(p)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </Modal>
  )
}
