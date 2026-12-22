import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { MapPin, Package, Phone, Plus, RotateCcw, Truck, CheckCircle2, XCircle } from 'lucide-react'
import { deliveryApi, deliveryStatus, personName, type Delivery, type DeliveryStatus, type StatusInput } from '@/api/wholesale'
import type { Customer, Order } from '@/api/sales'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PersonSelect, useTeam } from '@/pages/office/officeUi'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'

const COLUMNS: Array<{ status: DeliveryStatus; title: string; empty: string }> = [
  { status: 'pending', title: 'To pack', empty: 'Nothing waiting.' },
  { status: 'packed', title: 'Packed', empty: 'Nothing packed.' },
  { status: 'dispatched', title: 'On the road', empty: 'No one is out.' },
  { status: 'failed', title: 'Not delivered', empty: 'No failed runs.' },
]
const time = (v: string | null) => (v ? new Date(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '')

type Action = { delivery: Delivery; to: DeliveryStatus }

/** Deliveries: a board for the dispatcher, a run sheet for the driver. */
export function DeliveriesPage() {
  const { can } = usePermission()
  const manager = can('manage', 'delivery')
  const [creating, setCreating] = useState(false)
  const [action, setAction] = useState<Action | null>(null)
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['deliveries', 'board'],
    queryFn: () => deliveryApi.list({ open: 1, per_page: 100 }),
    refetchInterval: 30_000,
  })
  const done = useQuery({
    queryKey: ['deliveries', 'done'],
    queryFn: () => deliveryApi.list({ status: 'delivered', per_page: 20 }),
  })

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load deliveries." onRetry={() => refetch()} />
  const s = data.summary

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{manager ? 'Deliveries' : 'My deliveries'}</h1>
          <p className="text-sm text-gray-500">{manager ? 'Pack, send out with a driver, and see the cash come back.' : 'Your runs for today. Mark each one when you hand it over.'}</p>
        </div>
        {can('create', 'delivery') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New delivery</Button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="To pack" value={String(s.to_pack)} />
        <Stat label="On the road" value={String(s.on_the_road)} tone={s.on_the_road ? 'info' : undefined} />
        <Stat label="Delivered today" value={String(s.delivered_today)} tone={s.delivered_today ? 'good' : undefined} />
        <Stat label="Cash to collect" value={money(s.cash_to_collect)} />
        <Stat label="Cash collected today" value={money(s.cash_today)} />
      </div>

      {manager ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((c) => {
            const items = data.data.filter((d) => d.status === c.status)
            return (
              <section key={c.status} aria-label={c.title} className="flex flex-col rounded-xl bg-gray-100/70 p-3">
                <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold text-gray-700">{c.title}<span className="text-xs font-normal text-gray-500">{items.length}</span></h2>
                <div className="space-y-2">
                  {items.length === 0 && <p className="px-1 py-6 text-center text-xs text-gray-400">{c.empty}</p>}
                  {items.map((d) => <DeliveryCard key={d.id} d={d} manager onAction={(to) => setAction({ delivery: d, to })} />)}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {data.data.length === 0 && <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">No deliveries for you right now.</div>}
          {data.data.map((d) => <DeliveryCard key={d.id} d={d} manager={false} onAction={(to) => setAction({ delivery: d, to })} />)}
        </div>
      )}

      {(done.data?.data.length ?? 0) > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">Recently delivered</h2>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <tbody className="divide-y divide-gray-100">
                {done.data!.data.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 font-medium text-gray-900">{d.number}</td>
                    <td className="px-4 py-2.5">{d.contact_name ?? d.customer?.name}<span className="block text-xs text-gray-400">{d.area ?? d.address}</span></td>
                    <td className="px-4 py-2.5 text-gray-600">{d.driver ? personName(d.driver) : ''}</td>
                    <td className="px-4 py-2.5 text-gray-600">{d.delivered_at ? `${formatDate(d.delivered_at, 'MMM d')}, ${time(d.delivered_at)}` : ''}</td>
                    <td className="px-4 py-2.5 text-gray-600">{d.received_by ? `Signed by ${d.received_by}` : ''}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{Number(d.collected_amount) > 0 ? money(d.collected_amount) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <NewDelivery open={creating} onClose={() => setCreating(false)} />
      <ActionModal action={action} onClose={() => setAction(null)} />
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'info' | 'good' }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone === 'info' ? 'text-blue-700' : tone === 'good' ? 'text-green-700' : 'text-gray-900'}`}>{value}</p>
    </div>
  )
}

function DeliveryCard({ d, manager, onAction }: { d: Delivery; manager: boolean; onAction: (to: DeliveryStatus) => void }) {
  const qc = useQueryClient()
  const quick = useMutation({
    mutationFn: (to: DeliveryStatus) => deliveryApi.status(d.id, { status: to }),
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries({ queryKey: ['deliveries'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const late = d.status !== 'dispatched' && d.scheduled_for && d.scheduled_for < new Date().toISOString().slice(0, 10)

  return (
    <article className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-gray-400">{d.number}{d.order ? ` · ${d.order.number}` : ''}</p>
          <p className="truncate font-medium text-gray-900">{d.contact_name ?? d.customer?.name ?? 'Customer'}</p>
        </div>
        {!manager && <Badge variant={deliveryStatus[d.status].variant} size="sm">{deliveryStatus[d.status].label}</Badge>}
        {manager && late && <Badge variant="warning" size="sm">Late</Badge>}
      </div>
      <p className="mt-1.5 flex gap-1.5 text-sm text-gray-600"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" /><span>{d.address}{d.area ? <span className="text-gray-400"> · {d.area}</span> : null}</span></p>
      {d.phone && <a href={`tel:${d.phone}`} className="mt-1 flex items-center gap-1.5 text-sm text-primary-700 hover:underline"><Phone className="h-3.5 w-3.5" aria-hidden="true" />{d.phone}</a>}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
        {Number(d.cod_amount) > 0 && <span className="font-medium text-amber-700">Collect {money(d.cod_amount)}</span>}
        {d.driver && <span className="flex items-center gap-1"><Truck className="h-3.5 w-3.5" aria-hidden="true" />{personName(d.driver)}{d.vehicle ? `, ${d.vehicle}` : ''}</span>}
        {d.dispatched_at && d.status === 'dispatched' && <span>Left {time(d.dispatched_at)}</span>}
        {d.scheduled_for && d.status !== 'dispatched' && <span>For {formatDate(d.scheduled_for, 'EEE, MMM d')}</span>}
      </div>
      {d.status === 'failed' && d.failure_reason && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{d.failure_reason}</p>}

      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        {manager && d.status === 'pending' && <Button size="sm" variant="secondary" icon={<Package className="h-3.5 w-3.5" />} loading={quick.isPending} onClick={() => quick.mutate('packed')}>Packed</Button>}
        {manager && (d.status === 'pending' || d.status === 'packed') && <Button size="sm" icon={<Truck className="h-3.5 w-3.5" />} onClick={() => onAction('dispatched')}>Send out</Button>}
        {d.status === 'dispatched' && <>
          <Button size="sm" variant="secondary" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => onAction('failed')}>Not delivered</Button>
          <Button size="sm" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => onAction('delivered')}>Delivered</Button>
        </>}
        {manager && d.status === 'failed' && <>
          <Button size="sm" variant="ghost" onClick={() => quick.mutate('cancelled')}>Cancel</Button>
          <Button size="sm" variant="secondary" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => onAction('pending')}>Try again</Button>
        </>}
      </div>
    </article>
  )
}

function ActionModal({ action, onClose }: { action: Action | null; onClose: () => void }) {
  const qc = useQueryClient()
  const team = useTeam()
  const [driver, setDriver] = useState<number | null>(null)
  const [f, setF] = useState({ vehicle: '', collected: '', method: 'cash', received: '', reason: '', date: '' })

  useEffect(() => {
    if (!action) return
    const d = action.delivery
    setDriver(d.driver_id)
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    setF({ vehicle: d.vehicle ?? '', collected: d.order && Number(d.cod_amount) > 0 ? String(Number(d.cod_amount)) : '', method: 'cash', received: d.contact_name ?? '', reason: '', date: tomorrow })
  }, [action])

  const save = useMutation({
    mutationFn: () => {
      const d = action!.delivery
      const body: StatusInput = { status: action!.to }
      if (action!.to === 'dispatched') Object.assign(body, { driver_id: driver, vehicle: f.vehicle || null })
      if (action!.to === 'delivered') Object.assign(body, { collected_amount: Number(f.collected) || 0, method: f.method, received_by: f.received || null })
      if (action!.to === 'failed') body.failure_reason = f.reason
      if (action!.to === 'pending') body.scheduled_for = f.date || null
      return deliveryApi.status(d.id, body)
    },
    onSuccess: (res) => { toast.success(res.message); qc.invalidateQueries({ queryKey: ['deliveries'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  if (!action) return null
  const d = action.delivery
  const titles: Partial<Record<DeliveryStatus, string>> = { dispatched: 'Send out', delivered: 'Mark delivered', failed: 'Could not deliver', pending: 'Try again' }
  const ready = action.to === 'dispatched' ? !!driver : action.to === 'failed' ? f.reason.trim().length > 0 : true

  return (
    <Modal open onClose={onClose} size="md" title={`${titles[action.to]}: ${d.number}`} subtitle={`${d.contact_name ?? d.customer?.name ?? ''}, ${d.address}`}
           footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Back</Button><Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>{titles[action.to]}</Button></div>}>
      <div className="space-y-3">
        {action.to === 'dispatched' && <>
          <PersonSelect label="Driver" value={driver} onChange={setDriver} team={team} placeholder="Choose a driver" />
          <Input label="Vehicle" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="e.g. Van 2" />
        </>}
        {action.to === 'delivered' && <>
          {d.order && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Order {d.order.number}: {money(d.order.total)}, paid {money(d.order.paid_total)}.</p>}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Cash collected" type="number" min="0" step="any" value={f.collected} onChange={(e) => setF({ ...f, collected: e.target.value })} disabled={!d.order} />
            <Select label="How" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} disabled={!d.order}
                    options={[{ value: 'cash', label: 'Cash' }, { value: 'mobile', label: 'Mobile banking' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank' }]} />
          </div>
          {!d.order && <p className="text-xs text-gray-500">This delivery has no order, so no payment is taken here.</p>}
          <Input label="Received by" value={f.received} onChange={(e) => setF({ ...f, received: e.target.value })} />
        </>}
        {action.to === 'failed' && <>
          <Select label="What happened" value={['Nobody home', 'Customer refused', 'Wrong address', 'Could not reach by phone'].includes(f.reason) ? f.reason : ''}
                  onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Pick or type below"
                  options={['Nobody home', 'Customer refused', 'Wrong address', 'Could not reach by phone'].map((r) => ({ value: r, label: r }))} />
          <Input label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </>}
        {action.to === 'pending' && <Input label="Deliver on" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}
      </div>
    </Modal>
  )
}

function NewDelivery({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const team = useTeam()
  const [order, setOrder] = useState<Order | null>(null)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [driver, setDriver] = useState<number | null>(null)
  const [f, setF] = useState({ address: '', area: '', phone: '', date: '', cod: '', notes: '' })
  const filled = useRef({ address: '', phone: '' })

  useEffect(() => {
    if (open) { filled.current = { address: '', phone: '' }; setOrder(null); setCustomer(null); setDriver(null); setF({ address: '', area: '', phone: '', date: new Date().toISOString().slice(0, 10), cod: '', notes: '' }) }
  }, [open])
  useEffect(() => {
    const c = order?.customer ?? customer
    // A new recipient replaces what the last one filled in, but not what was typed by hand.
    const last = filled.current
    const next = { address: c?.address ?? '', phone: c?.phone ?? '' }
    filled.current = next
    setF((x) => ({
      ...x,
      address: !x.address || x.address === last.address ? next.address : x.address,
      phone: !x.phone || x.phone === last.phone ? next.phone : x.phone,
      cod: order ? String(Math.max(Number(order.total) - Number(order.paid_total), 0)) : '',
    }))
  }, [order, customer])

  const save = useMutation({
    mutationFn: () => deliveryApi.create({
      order_id: order?.id ?? null, customer_id: order ? null : customer?.id ?? null, address: f.address || null, area: f.area || null,
      phone: f.phone || null, scheduled_for: f.date || null, cod_amount: f.cod === '' ? null : Number(f.cod), driver_id: driver, notes: f.notes || null,
    }),
    onSuccess: (d) => { toast.success(`Delivery ${d.number} created.`); qc.invalidateQueries({ queryKey: ['deliveries'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not create the delivery.')),
  })

  return (
    <Modal open={open} onClose={onClose} size="lg" title="New delivery"
           footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.address.trim()} onClick={() => save.mutate()}>Create delivery</Button></div>}>
      <div className="space-y-3">
        <AsyncCombobox<Order> label="From an order" endpoint="/orders" params={{ status: 'completed' }} value={order} onChange={setOrder} nullLabel="No order"
                              getLabel={(o) => `${o.number}${o.customer ? `, ${o.customer.name}` : ''}`}
                              getDescription={(o) => `${money(o.total)}${o.payment_status !== 'paid' ? `, ${money(Number(o.total) - Number(o.paid_total))} due` : ', paid'}`} placeholder="Search orders…" />
        {!order && <AsyncCombobox<Customer> label="Customer" endpoint="/customers" value={customer} onChange={setCustomer} getLabel={(c) => c.name} getDescription={(c) => c.phone ?? undefined} placeholder="Search customers…" />}
        <Input label="Address *" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Area or route" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="e.g. Mirpur" />
          <Input label="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <Input label="Deliver on" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <Input label="Cash to collect" type="number" min="0" step="any" value={f.cod} onChange={(e) => setF({ ...f, cod: e.target.value })} placeholder={order ? '0' : 'Needs an order'} disabled={!order} />
        </div>
        <PersonSelect label="Driver" value={driver} onChange={setDriver} team={team} placeholder="Choose later" />
        <Input label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
    </Modal>
  )
}
