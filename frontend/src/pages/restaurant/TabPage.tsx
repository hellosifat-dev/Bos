import { useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, ArrowRightLeft, Ban, Check, ChefHat, Minus, Plus, Printer, Search, Trash2, Users, X } from 'lucide-react'
import apiClient from '@/api/client'
import { dishStatusLabel, lineTotal, restaurantApi, type AddOn, type DishStatus, type Tab, type TabItem } from '@/api/restaurant'
import { paymentMethods, posApi, type Customer, type PosProduct } from '@/api/sales'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { getErrorMessage, money } from '@/utils/format'

type MenuItem = PosProduct & { options?: AddOn[] | null; type?: string }

const statusTone: Record<DishStatus, string> = {
  new: 'bg-amber-100 text-amber-800', sent: 'bg-gray-100 text-gray-700', preparing: 'bg-blue-100 text-blue-800',
  ready: 'bg-green-100 text-green-800', served: 'bg-white text-gray-500 ring-1 ring-gray-200', void: 'bg-red-50 text-red-700',
}

/** One table's tab: pick dishes from the menu, send them to the kitchen, serve, and take payment. */
export function TabPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const { data: tab, isLoading, error, refetch } = useQuery({ queryKey: ['tab', id], queryFn: () => restaurantApi.tab(id!), refetchInterval: 15_000 })
  const [paying, setPaying] = useState(false)
  const [moving, setMoving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [voiding, setVoiding] = useState<TabItem | null>(null)

  const apply = (t: Tab) => { qc.setQueryData(['tab', id], t); qc.invalidateQueries({ queryKey: ['floor'] }) }
  const fail = (e: unknown) => toast.error(getErrorMessage(e))
  const add = useMutation({ mutationFn: (v: { product: MenuItem; options?: string[]; note?: string; quantity?: number }) =>
    restaurantApi.addItems(tab!.id, [{ product_id: v.product.id, quantity: v.quantity ?? 1, options: v.options, note: v.note }]), onSuccess: (r) => apply(r.data), onError: fail })
  const send = useMutation({ mutationFn: () => restaurantApi.send(tab!.id), onSuccess: (r) => { apply(r.data); toast.success(r.message) }, onError: fail })
  const remove = useMutation({ mutationFn: (item: number) => restaurantApi.removeItem(tab!.id, item), onSuccess: (r) => apply(r.data), onError: fail })
  const dish = useMutation({ mutationFn: (v: { item: number; status: DishStatus }) => restaurantApi.dish(v.item, v.status),
    onSuccess: () => { refetch(); setVoiding(null); qc.invalidateQueries({ queryKey: ['floor'] }) }, onError: fail })
  const guests = useMutation({ mutationFn: (n: number) => restaurantApi.updateTab(tab!.id, { guests: n }), onSuccess: (r) => apply(r.data), onError: fail })
  const cancel = useMutation({ mutationFn: () => restaurantApi.cancel(tab!.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['floor'] }); toast.success('Tab cancelled.'); navigate('/app/floor') }, onError: fail })

  if (isLoading) return <PageSpinner />
  if (error || !tab) return <ErrorState error={error} title="Could not load this tab." onRetry={() => refetch()} />

  const open = tab.status === 'open'
  const lines = tab.items.filter((i) => i.status !== 'void')
  const unpaid = lines.filter((i) => !i.order_id)
  const canOrder = open && can('create', 'tables')

  return (
    <div className="space-y-4 print:space-y-2">
      <button type="button" onClick={() => navigate('/app/floor')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 print:hidden">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Floor
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{tab.name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
            <span className="font-mono text-xs">{tab.number}</span>
            {open && tab.table ? (
              <span className="inline-flex items-center gap-1 print:hidden">
                <Users className="h-4 w-4" aria-hidden />
                <button type="button" aria-label="Fewer guests" className="rounded p-0.5 hover:bg-gray-100 disabled:opacity-40" disabled={tab.guests <= 1 || !can('edit', 'tables')} onClick={() => guests.mutate(tab.guests - 1)}><Minus className="h-3.5 w-3.5" /></button>
                <span className="tabular-nums">{tab.guests} guests</span>
                <button type="button" aria-label="More guests" className="rounded p-0.5 hover:bg-gray-100 disabled:opacity-40" disabled={!can('edit', 'tables')} onClick={() => guests.mutate(tab.guests + 1)}><Plus className="h-3.5 w-3.5" /></button>
              </span>
            ) : tab.table && <span>{tab.guests} guests</span>}
            {tab.waiter && <span>Served by {tab.waiter.first_name}</span>}
            {!open && <span className="font-medium capitalize text-gray-700">{tab.status}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print bill</Button>
          {open && tab.table && can('edit', 'tables') && <Button variant="secondary" icon={<ArrowRightLeft className="h-4 w-4" />} onClick={() => setMoving(true)}>Move</Button>}
          {open && can('delete', 'tables') && !tab.items.some((i) => i.order_id) && <Button variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => setCancelling(true)}>Cancel tab</Button>}
        </div>
      </div>

      <div className={`grid gap-4 ${canOrder ? 'lg:grid-cols-[minmax(0,1fr)_24rem]' : 'max-w-xl'}`}>
        {canOrder && <Menu onPick={(product, options, note) => add.mutate({ product, options, note })} busy={add.isPending} />}

        <section className="flex flex-col rounded-xl border border-gray-200 bg-white lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)]">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-semibold text-gray-900">Bill</h2>
            <span className="text-xs text-gray-500">{lines.length} {lines.length === 1 ? 'dish' : 'dishes'}</span>
          </header>
          {lines.length === 0 ? <p className="px-4 py-8 text-center text-sm text-gray-500">{canOrder ? 'Tap a dish on the menu to add it.' : 'Nothing ordered.'}</p> : (
            <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto">
              {tab.items.map((i) => (
                <li key={i.id} className={`flex items-start gap-3 px-4 py-2.5 ${i.status === 'void' ? 'opacity-50' : ''}`}>
                  <span className="w-7 shrink-0 pt-0.5 text-right text-sm font-semibold tabular-nums text-gray-900">{Number(i.quantity)}×</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-medium text-gray-900 ${i.status === 'void' ? 'line-through' : ''}`}>{i.name}</span>
                    {(i.options?.length || i.note) && <span className="block text-xs text-gray-500">{[...(i.options ?? []).map((o) => `+ ${o.name}`), i.note].filter(Boolean).join(', ')}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 print:hidden">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusTone[i.status]}`}>{dishStatusLabel[i.status]}</span>
                      {i.order_id && <span className="rounded-full bg-gray-900 px-2 py-0.5 text-[11px] font-medium text-white">Paid</span>}
                      {open && i.status === 'ready' && can('edit', 'tables') && (
                        <button type="button" onClick={() => dish.mutate({ item: i.id, status: 'served' })} className="inline-flex items-center gap-0.5 rounded-full bg-green-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-green-700">
                          <Check className="h-3 w-3" aria-hidden />Served
                        </button>
                      )}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums text-gray-900">{money(lineTotal(i))}</span>
                  {open && !i.order_id && (i.status === 'new' ? canOrder : ['sent', 'preparing'].includes(i.status) && can('edit', 'tables')) && (
                    <button type="button" aria-label={i.status === 'new' ? `Remove ${i.name}` : `Void ${i.name}`} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600 print:hidden"
                            onClick={() => (i.status === 'new' ? remove.mutate(i.id) : setVoiding(i))}>
                      {i.status === 'new' ? <Trash2 className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <footer className="space-y-3 border-t px-4 py-3">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between text-gray-600"><dt>Dishes</dt><dd className="tabular-nums">{money(tab.totals.subtotal)}</dd></div>
              {tab.totals.tax > 0 && <div className="flex justify-between text-gray-600"><dt>Tax</dt><dd className="tabular-nums">{money(tab.totals.tax)}</dd></div>}
              {tab.totals.paid > 0 && <div className="flex justify-between text-gray-600"><dt>Paid</dt><dd className="tabular-nums">{money(tab.totals.paid)}</dd></div>}
              <div className="flex justify-between text-base font-semibold text-gray-900"><dt>{tab.totals.paid > 0 ? 'Left to pay' : 'To pay'}</dt><dd className="tabular-nums">{money(tab.totals.due)}</dd></div>
            </dl>
            {open && (
              <div className="grid grid-cols-2 gap-2 print:hidden">
                <Button variant="secondary" icon={<ChefHat className="h-4 w-4" />} disabled={tab.totals.unsent === 0 || !canOrder} loading={send.isPending} onClick={() => send.mutate()}>
                  Send{tab.totals.unsent ? ` (${tab.totals.unsent})` : ''}
                </Button>
                <Button disabled={unpaid.length === 0 || !can('pay', 'tables')} onClick={() => setPaying(true)}>Pay</Button>
              </div>
            )}
          </footer>
        </section>
      </div>

      {paying && <PayModal tab={tab} onClose={() => setPaying(false)} onPaid={(t, message, change) => {
        apply(t); setPaying(false)
        toast.success(change > 0 ? `${message} Change: ${money(change)}` : message)
        if (t.status === 'closed') navigate('/app/floor')
      }} />}
      {moving && <MoveModal tab={tab} onClose={() => setMoving(false)} onMoved={(t) => { apply(t); setMoving(false) }} />}
      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} onConfirm={() => voiding && dish.mutate({ item: voiding.id, status: 'void' })} loading={dish.isPending}
                     title={`Void ${voiding?.name}?`} confirmLabel="Void dish" variant="danger">
        The kitchen may already be cooking it. It comes off the bill.
      </ConfirmDialog>
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onConfirm={() => cancel.mutate()} loading={cancel.isPending}
                     title="Cancel this tab?" confirmLabel="Cancel tab" variant="danger">
        Every dish comes off and the table is free again.
      </ConfirmDialog>
    </div>
  )
}

function Menu({ onPick, busy }: { onPick: (p: MenuItem, options?: string[], note?: string) => void; busy: boolean }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [choosing, setChoosing] = useState<MenuItem | null>(null)
  const term = useDebouncedValue(search, 250)
  const { data: categories = [] } = useQuery({ queryKey: ['options', '/categories'], queryFn: () => apiClient.get('/categories', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>) })
  const { data: menu = [], isFetching } = useQuery({
    queryKey: ['menu', term, category],
    queryFn: () => posApi.products({ search: term || undefined, category_id: category || undefined }) as Promise<MenuItem[]>,
    placeholderData: keepPreviousData,
  })
  const dishes = menu.filter((p) => p.type !== 'service')

  return (
    <section className="min-w-0 space-y-3 print:hidden">
      <Input aria-label="Search the menu" placeholder="Search the menu" leftIcon={<Search className="h-4 w-4" />} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        {[{ id: 0, name: 'All' }, ...categories].map((c) => {
          const active = String(c.id || '') === category
          return (
            <button key={c.id} type="button" onClick={() => setCategory(c.id ? String(c.id) : '')}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${active ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'}`}>
              {c.name}
            </button>
          )
        })}
      </div>
      <div className={`grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2 ${isFetching ? 'opacity-70' : ''}`}>
        {dishes.map((p) => (
          <button key={p.id} type="button" disabled={busy || (p.track_stock && p.available <= 0)}
                  onClick={() => (p.options?.length ? setChoosing(p) : onPick(p))}
                  className="flex min-h-[5.5rem] flex-col rounded-xl border border-gray-200 bg-white p-3 text-left hover:border-primary-400 disabled:cursor-not-allowed disabled:opacity-50">
            <span className="line-clamp-2 text-sm font-medium text-gray-900">{p.name}</span>
            {p.track_stock && p.available <= 0 ? <span className="text-xs text-red-600">Sold out</span> : p.options?.length ? <span className="text-xs text-gray-500">Add-ons</span> : null}
            <span className="mt-auto pt-2 text-sm font-semibold tabular-nums text-gray-900">{money(p.sell_price)}</span>
          </button>
        ))}
        {dishes.length === 0 && <p className="col-span-full py-8 text-center text-sm text-gray-500">No dishes match.</p>}
      </div>
      {choosing && <AddOnModal product={choosing} onClose={() => setChoosing(null)} onAdd={(opts, note) => { onPick(choosing, opts, note); setChoosing(null) }} />}
    </section>
  )
}

function AddOnModal({ product, onClose, onAdd }: { product: MenuItem; onClose: () => void; onAdd: (options: string[], note?: string) => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState('')
  const price = Number(product.sell_price) + (product.options ?? []).filter((o) => picked.includes(o.name)).reduce((s, o) => s + Number(o.price || 0), 0)
  return (
    <Modal open onClose={onClose} title={product.name} size="sm"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => onAdd(picked, note.trim() || undefined)}>Add {money(price)}</Button></>}>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-gray-700">Add-ons</legend>
        {(product.options ?? []).map((o) => (
          <label key={o.name} className="flex cursor-pointer items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-sm hover:bg-gray-50">
            <span className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary-600" checked={picked.includes(o.name)}
                     onChange={(e) => setPicked(e.target.checked ? [...picked, o.name] : picked.filter((n) => n !== o.name))} />
              {o.name}
            </span>
            <span className="tabular-nums text-gray-600">{Number(o.price) ? `+ ${money(o.price)}` : 'Free'}</span>
          </label>
        ))}
      </fieldset>
      <Input className="mt-3" label="Note for the kitchen" placeholder="e.g. less spicy" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  )
}

function PayModal({ tab, onClose, onPaid }: { tab: Tab; onClose: () => void; onPaid: (t: Tab, message: string, change: number) => void }) {
  const unpaid = tab.items.filter((i) => i.status !== 'void' && !i.order_id)
  const [split, setSplit] = useState(false)
  const [picked, setPicked] = useState<number[]>(unpaid.map((i) => i.id))
  const [customer, setCustomer] = useState<Customer | null>(tab.customer as Customer | null)
  const [discount, setDiscount] = useState('')
  const [method, setMethod] = useState('cash')
  const [tendered, setTendered] = useState('')

  const chosen = split ? unpaid.filter((i) => picked.includes(i.id)) : unpaid
  const total = useMemo(() => {
    const net = chosen.reduce((s, i) => s + lineTotal(i), 0)
    const tax = chosen.reduce((s, i) => s + lineTotal(i) * Number(i.product?.tax_rate ?? 0) / 100, 0)
    const d = Math.min(Number(discount) || 0, net)
    return Math.max(0, Math.round((net + tax - (net > 0 ? d * (net + tax) / net : 0)) * 100) / 100)
  }, [chosen, discount])
  const cash = Number(tendered) || 0
  const short = !customer && method === 'cash' && tendered !== '' && cash < total

  const pay = useMutation({
    mutationFn: () => restaurantApi.pay(tab.id, {
      item_ids: split ? picked : undefined, customer_id: customer?.id ?? null, discount: Number(discount) || 0,
      method, tendered: method === 'cash' && tendered !== '' ? cash : undefined,
    }),
    onSuccess: (r) => onPaid(r.data.tab, r.message, r.change),
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <Modal open onClose={onClose} title={`Pay: ${tab.name}`} size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
             <Button loading={pay.isPending} disabled={chosen.length === 0 || short} onClick={() => pay.mutate()}>Take {money(total)}</Button></>}>
      <div className="space-y-4">
        <div className="inline-flex rounded-lg border border-gray-200 p-0.5" role="group" aria-label="How to pay">
          {[[false, 'Whole bill'], [true, 'Split by dishes']].map(([v, label]) => (
            <button key={String(v)} type="button" onClick={() => setSplit(v as boolean)} aria-pressed={split === v}
                    className={`rounded-md px-3 py-1.5 text-sm ${split === v ? 'bg-primary-600 text-white' : 'text-gray-700 hover:bg-gray-50'}`}>{label as string}</button>
          ))}
        </div>
        {split && (
          <ul className="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
            {unpaid.map((i) => (
              <li key={i.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary-600" checked={picked.includes(i.id)}
                         onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))} />
                  <span className="flex-1">{Number(i.quantity)}× {i.name}</span>
                  <span className="tabular-nums">{money(lineTotal(i))}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <AsyncCombobox<Customer> label="Customer (optional)" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={setCustomer}
                                   getLabel={(c) => c.name} getDescription={(c) => c.phone} nullLabel="Walk-in guest" />
          <Input label="Discount" type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
          <Select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} options={paymentMethods} />
          {method === 'cash' && <Input label="Cash given" type="number" min={0} value={tendered} onChange={(e) => setTendered(e.target.value)}
                                       hint={tendered !== '' && cash >= total ? `Change: ${money(cash - total)}` : short ? 'Less than the bill.' : undefined} />}
        </div>
        <p className="flex items-baseline justify-between border-t pt-3 text-lg font-semibold text-gray-900"><span>To pay now</span><span className="tabular-nums">{money(total)}</span></p>
      </div>
    </Modal>
  )
}

function MoveModal({ tab, onClose, onMoved }: { tab: Tab; onClose: () => void; onMoved: (t: Tab) => void }) {
  const { data } = useQuery({ queryKey: ['floor'], queryFn: restaurantApi.floor })
  const free = (data?.tables ?? []).filter((t) => !t.tab)
  const move = useMutation({ mutationFn: (tableId: number) => restaurantApi.move(tab.id, tableId), onSuccess: (r) => { toast.success(r.message); onMoved(r.data) }, onError: (e) => toast.error(getErrorMessage(e)) })
  return (
    <Modal open onClose={onClose} title={`Move ${tab.name} to`} size="md">
      {free.length === 0 ? <p className="text-sm text-gray-500">Every table is busy.</p> : (
        <div className="grid grid-cols-3 gap-2">
          {free.map((t) => (
            <button key={t.id} type="button" disabled={move.isPending} onClick={() => move.mutate(t.id)}
                    className="rounded-lg border border-gray-200 p-3 text-left hover:border-primary-400">
              <span className="block font-semibold text-gray-900">{t.name}</span>
              <span className="text-xs text-gray-500">{t.area ? `${t.area}, ` : ''}{t.seats} seats</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
