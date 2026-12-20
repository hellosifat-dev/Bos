import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChefHat, Minus, Pencil, Plus, Settings2, ShoppingBag, Trash2, Users } from 'lucide-react'
import { restaurantApi, minutesSince, type DiningTable, type TabBrief } from '@/api/restaurant'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage, money } from '@/utils/format'

/** The dining room at a glance: which tables are free, who has waited long, what is ready. */
export function FloorPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [seat, setSeat] = useState<DiningTable | 'takeaway' | null>(null)
  const [manage, setManage] = useState(false)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['floor'], queryFn: restaurantApi.floor, refetchInterval: 15_000 })
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t) }, [])

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load the floor." onRetry={() => refetch()} />

  const areas = new Map<string, typeof data.tables>()
  data.tables.forEach((t) => areas.set(t.area || 'Tables', [...(areas.get(t.area || 'Tables') ?? []), t]))
  const busy = data.tables.filter((t) => t.tab).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Floor</h1>
          <p className="text-sm text-gray-500">
            {busy} of {data.tables.length} tables busy, {data.today.guests} guests today, {data.today.closed} bills paid.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('view', 'kitchen') && <Link to="/app/kitchen"><Button variant="secondary" icon={<ChefHat className="h-4 w-4" />}>Kitchen</Button></Link>}
          {can('manage', 'tables') && <Button variant="secondary" icon={<Settings2 className="h-4 w-4" />} onClick={() => setManage(true)}>Tables</Button>}
          {can('create', 'tables') && <Button icon={<ShoppingBag className="h-4 w-4" />} onClick={() => setSeat('takeaway')}>Takeaway</Button>}
        </div>
      </div>

      {data.tables.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
          <p className="font-medium text-gray-900">No tables yet</p>
          <p className="mt-1 text-sm text-gray-500">Add your tables once; then tap a free table to seat guests.</p>
          {can('manage', 'tables') && <Button className="mt-4" icon={<Plus className="h-4 w-4" />} onClick={() => setManage(true)}>Add tables</Button>}
        </div>
      ) : [...areas.entries()].map(([area, tables]) => (
        <section key={area}>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">{area}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {tables.map((t) => (
              <TableTile key={t.id} table={t} tab={t.tab}
                         onClick={() => (t.tab ? navigate(`/app/floor/tabs/${t.tab.id}`) : can('create', 'tables') && setSeat(t))} />
            ))}
          </div>
        </section>
      ))}

      {data.takeaway.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">Takeaway</h2>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {data.takeaway.map((t) => (
              <li key={t.id}>
                <Link to={`/app/floor/tabs/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-900">{t.label || t.number}</span>
                    <span className="text-xs text-gray-500">{t.items} items, {minutesSince(t.opened_at)} min ago</span>
                  </span>
                  <TabFlags tab={t} />
                  <span className="font-semibold tabular-nums text-gray-900">{money(t.due)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SeatModal target={seat} onClose={() => setSeat(null)} onOpened={(id) => navigate(`/app/floor/tabs/${id}`)} />
      <TablesModal open={manage} onClose={() => setManage(false)} />
    </div>
  )
}

function TableTile({ table, tab, onClick }: { table: DiningTable; tab: TabBrief | null; onClick: () => void }) {
  const waited = tab ? minutesSince(tab.opened_at) : 0
  return (
    <button type="button" onClick={onClick}
            className={`flex min-h-[7.5rem] flex-col rounded-xl border p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
              tab ? 'border-primary-200 bg-primary-50 hover:border-primary-400' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
      <span className="flex items-center justify-between">
        <span className="text-lg font-bold text-gray-900">{table.name}</span>
        <span className="inline-flex items-center gap-1 text-xs text-gray-500"><Users className="h-3.5 w-3.5" aria-hidden />{tab ? `${tab.guests}/${table.seats}` : table.seats}</span>
      </span>
      {tab ? (
        <>
          <span className="mt-1 text-xs text-gray-600">{waited < 60 ? `${waited} min` : `${Math.floor(waited / 60)} h ${waited % 60} min`}{tab.waiter ? `, ${tab.waiter.first_name}` : ''}</span>
          <span className="mt-auto pt-2">
            <TabFlags tab={tab} />
            <span className="mt-1 block text-right font-semibold tabular-nums text-gray-900">{money(tab.due)}</span>
          </span>
        </>
      ) : <span className="mt-auto text-sm text-gray-400">Free</span>}
    </button>
  )
}

function TabFlags({ tab }: { tab: TabBrief }) {
  return (
    <span className="flex flex-wrap gap-1">
      {tab.ready > 0 && <span className="whitespace-nowrap rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">{tab.ready} ready</span>}
      {tab.unsent > 0 && <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{tab.unsent} not sent</span>}
    </span>
  )
}

function SeatModal({ target, onClose, onOpened }: { target: DiningTable | 'takeaway' | null; onClose: () => void; onOpened: (id: number) => void }) {
  const qc = useQueryClient()
  const [guests, setGuests] = useState(2)
  const [label, setLabel] = useState('')
  useEffect(() => { if (target) { setGuests(target === 'takeaway' ? 1 : Math.min(2, target.seats)); setLabel('') } }, [target])
  const takeaway = target === 'takeaway'
  const open = useMutation({
    mutationFn: () => restaurantApi.open(takeaway ? { label: label.trim() || undefined, guests: 1 } : { table_id: (target as DiningTable).id, guests }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['floor'] }); onClose(); onOpened(r.data.id) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  if (!target) return null
  return (
    <Modal open onClose={onClose} title={takeaway ? 'New takeaway order' : `Seat guests at ${(target as DiningTable).name}`} size="sm"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={open.isPending} onClick={() => open.mutate()}>Open tab</Button></>}>
      {takeaway ? (
        <Input label="Name or note" placeholder="e.g. Rafi, pick-up 8pm" value={label} onChange={(e) => setLabel(e.target.value)} autoFocus />
      ) : (
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">Guests</p>
          <div className="flex items-center gap-3">
            <Button variant="secondary" aria-label="Fewer guests" onClick={() => setGuests(Math.max(1, guests - 1))} icon={<Minus className="h-4 w-4" />} />
            <span className="w-10 text-center text-2xl font-bold tabular-nums">{guests}</span>
            <Button variant="secondary" aria-label="More guests" onClick={() => setGuests(Math.min(99, guests + 1))} icon={<Plus className="h-4 w-4" />} />
            <span className="text-sm text-gray-500">{(target as DiningTable).seats} seats</span>
          </div>
        </div>
      )}
    </Modal>
  )
}

function TablesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: tables = [] } = useQuery({ queryKey: ['dining-tables'], queryFn: restaurantApi.tables, enabled: open })
  const blank = { name: '', area: '', seats: '4' }
  const [f, setF] = useState(blank)
  const [editing, setEditing] = useState<DiningTable | null>(null)
  const [removing, setRemoving] = useState<DiningTable | null>(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['dining-tables'] }); qc.invalidateQueries({ queryKey: ['floor'] }) }
  const save = useMutation({
    mutationFn: () => restaurantApi.saveTable({ name: f.name.trim(), area: f.area.trim() || null, seats: Number(f.seats) || 1, position: editing?.position ?? tables.length }, editing?.id),
    onSuccess: () => { refresh(); setF({ ...blank, area: f.area }); setEditing(null) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => restaurantApi.deleteTable(id),
    onSuccess: () => { refresh(); setRemoving(null) },
    onError: (e) => { toast.error(getErrorMessage(e)); setRemoving(null) },
  })

  return (
    <Modal open={open} onClose={onClose} title="Tables" subtitle="Name each table and the area it is in. Order here is the order on the floor." size="lg">
      <form className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) save.mutate() }}>
        <Input label="Table" placeholder="T1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input label="Area" placeholder="Main hall" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} />
        <Input label="Seats" type="number" min={1} value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value })} />
        <Button type="submit" loading={save.isPending} disabled={!f.name.trim()}>{editing ? 'Save' : 'Add'}</Button>
      </form>
      <ul className="mt-4 max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
        {tables.length === 0 && <li className="px-4 py-6 text-center text-sm text-gray-500">No tables yet.</li>}
        {tables.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
            <span><span className="font-medium text-gray-900">{t.name}</span> <span className="text-gray-500">{t.area ? `${t.area}, ` : ''}{t.seats} seats</span></span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} icon={<Pencil className="h-4 w-4" />}
                      onClick={() => { setEditing(t); setF({ name: t.name, area: t.area ?? '', seats: String(t.seats) }) }} />
              <Button size="sm" variant="ghost" aria-label={`Remove ${t.name}`} icon={<Trash2 className="h-4 w-4" />} onClick={() => setRemoving(t)} />
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} loading={remove.isPending}
                     title={`Remove ${removing?.name}?`} confirmLabel="Remove table" variant="danger">
        Past bills keep their table name.
      </ConfirmDialog>
    </Modal>
  )
}
