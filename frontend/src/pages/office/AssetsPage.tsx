import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Calculator, Plus, Search } from 'lucide-react'
import { isoDate, officeApi, type Asset, type AssetStatus } from '@/api/office'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { AssetStatusBadge } from './officeUi'

interface EmployeeOption { id: number | string; name: string; employee_code?: string }
const paidFromOptions = [
  { value: 'none', label: 'Do not post (already in the books)' },
  { value: 'cash', label: 'Paid in cash' },
  { value: 'bank', label: 'Paid from bank' },
  { value: 'payable', label: 'Owed to supplier' },
  { value: 'opening', label: 'Owned before using BOS' },
]

export function AssetsPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [tab, setTab] = useState<'list' | 'depreciation'>('list')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<AssetStatus | ''>('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const q = useDebouncedValue(search, 300)
  const stats = useQuery({ queryKey: ['assets', 'stats'], queryFn: () => officeApi.assetStats() })
  const list = useQuery({
    queryKey: ['assets', 'list', q, status, category, page],
    queryFn: () => officeApi.assets({ search: q || undefined, status: status || undefined, category: category || undefined, page, per_page: 25 }),
    enabled: tab === 'list',
  })

  const columns: Column<Asset>[] = [
    { key: 'tag', header: 'Tag', cell: (a) => <span className="font-mono text-xs text-gray-600">{a.tag}</span> },
    { key: 'name', header: 'Asset', cell: (a) => <div><p className="font-medium text-gray-900">{a.name}</p><p className="text-xs text-gray-500">{[a.category, a.serial_number].filter(Boolean).join(', ')}</p></div> },
    { key: 'status', header: 'Status', cell: (a) => <AssetStatusBadge status={a.status} /> },
    { key: 'who', header: 'With', cell: (a) => a.employee?.name ?? <span className="text-gray-400">{a.location || 'Store'}</span> },
    { key: 'cost', header: 'Cost', align: 'right', cell: (a) => <span className="tabular-nums">{money(a.cost)}</span> },
    { key: 'book', header: 'Book value', align: 'right', cell: (a) => <span className="font-medium tabular-nums">{money(a.book_value)}</span> },
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Office assets</h1>
          <p className="text-sm text-gray-500">Laptops, furniture and equipment: who has what, repairs and value over time.</p>
        </div>
        {can('create', 'assets') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Add asset</Button>}
      </div>

      {stats.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Assets in use" value={String(stats.data.count)} note={`${stats.data.assigned} with staff, ${stats.data.in_repair} in repair`} />
          <Stat label="Bought for" value={money(stats.data.cost)} />
          <Stat label="Value now" value={money(stats.data.book_value)} />
          <Stat label="Depreciation a month" value={money(stats.data.monthly)} />
        </div>
      )}

      <Tabs label="Assets sections" value={tab} onChange={setTab} tabs={[['list', 'Register'], ...(can('manage', 'assets') ? [['depreciation', 'Depreciation'] as const] : [])] as const} />

      {tab === 'depreciation' ? <DepreciationPanel /> : (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="w-full sm:w-72">
              <Input aria-label="Search assets" placeholder="Search name, tag or serial" leftIcon={<Search className="h-4 w-4" />} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
            </div>
            <div className="w-full sm:w-40"><Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as AssetStatus | ''); setPage(1) }}
                    options={[{ value: '', label: 'Any status' }, { value: 'in_store', label: 'In store' }, { value: 'assigned', label: 'With staff' }, { value: 'repair', label: 'In repair' }, { value: 'retired', label: 'Retired' }]} /></div>
            <div className="w-full sm:w-44"><Select aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }}
                    options={[{ value: '', label: 'All categories' }, ...(stats.data?.categories ?? []).map((c) => ({ value: c, label: c }))]} /></div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white">
            <Table columns={columns} data={list.data?.data ?? []} keyExtractor={(a) => a.id} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()}
                   onRowClick={(a) => navigate(`/app/assets/${a.id}`)} rowLabel={(a) => `Open ${a.name}`} emptyMessage="No assets match. Add the first one to start the register." />
            {list.data && list.data.meta.last_page > 1 && <div className="border-t border-gray-100 px-4 py-3"><Pagination page={page} total={list.data.meta.total} perPage={list.data.meta.per_page} onChange={setPage} /></div>}
          </div>
        </>
      )}
      <AssetFormModal open={creating} onClose={() => setCreating(false)} categories={stats.data?.categories ?? []} onSaved={(a) => navigate(`/app/assets/${a.id}`)} />
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900">{value}</p>
      {note && <p className="text-xs text-gray-500">{note}</p>}
    </div>
  )
}

function AssetFormModal({ open, onClose, asset, categories, onSaved }: { open: boolean; onClose: () => void; asset?: Asset; categories: string[]; onSaved?: (a: Asset) => void }) {
  const qc = useQueryClient()
  const blank = { name: '', tag: '', category: '', serial_number: '', location: '', purchase_date: isoDate(new Date()), cost: '', salvage_value: '', useful_life_months: '36', notes: '', paid_from: 'none' }
  const [f, setF] = useState(blank)
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) setF(asset ? { ...blank, name: asset.name, tag: asset.tag, category: asset.category ?? '', serial_number: asset.serial_number ?? '', location: asset.location ?? '',
      salvage_value: asset.salvage_value, useful_life_months: String(asset.useful_life_months), notes: asset.notes ?? '' } : blank)
  }
  const locked = !!asset && Number(asset.accumulated_depreciation) > 0
  const save = useMutation({
    mutationFn: () => {
      const common = { name: f.name, tag: f.tag || null, category: f.category || null, serial_number: f.serial_number || null, location: f.location || null, notes: f.notes || null }
      const value = locked ? {} : { salvage_value: f.salvage_value || 0, useful_life_months: Number(f.useful_life_months) || null }
      return officeApi.saveAsset(asset ? { ...common, ...value } : { ...common, ...value, purchase_date: f.purchase_date, cost: f.cost, paid_from: f.paid_from }, asset?.id)
    },
    onSuccess: (r) => { toast.success(asset ? 'Asset saved.' : 'Asset added.'); qc.invalidateQueries({ queryKey: ['assets'] }); qc.invalidateQueries({ queryKey: ['asset'] }); onClose(); onSaved?.(r.data) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  const monthly = f.cost && f.useful_life_months ? Math.max(0, (Number(f.cost) - Number(f.salvage_value || 0)) / Number(f.useful_life_months)) : 0
  return (
    <Modal open={open} onClose={onClose} title={asset ? `Edit ${asset.tag}` : 'Add an asset'} size="xl"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || (!asset && !f.cost)} loading={save.isPending} onClick={() => save.mutate()}>{asset ? 'Save asset' : 'Add asset'}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="Name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Dell Latitude 5440" autoFocus /></div>
        <div>
          <Input label="Category" list="asset-categories" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Laptop" />
          <datalist id="asset-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <Input label="Tag" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })} placeholder="Made for you if empty" />
        <Input label="Serial number" value={f.serial_number} onChange={(e) => setF({ ...f, serial_number: e.target.value })} />
        <Input label="Where it is kept" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Head office, 3rd floor" />
        {!asset && <>
          <Input label="Bought on *" type="date" value={f.purchase_date} max={isoDate(new Date())} onChange={(e) => setF({ ...f, purchase_date: e.target.value })} />
          <Input label="Cost *" type="number" min="0" step="0.01" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} />
          <div className="sm:col-span-2"><Select label="How was it paid?" value={f.paid_from} onChange={(e) => setF({ ...f, paid_from: e.target.value })} options={paidFromOptions} /></div>
        </>}
        <Input label="Value at the end" type="number" min="0" step="0.01" disabled={locked} value={f.salvage_value} onChange={(e) => setF({ ...f, salvage_value: e.target.value })} hint="What you could sell it for when worn out." />
        <Input label="Useful life (months)" type="number" min="1" max="600" disabled={locked} value={f.useful_life_months} onChange={(e) => setF({ ...f, useful_life_months: e.target.value })} />
        {locked && <p className="-mt-2 text-xs text-gray-500 sm:col-span-2">Value and life are fixed once depreciation has been posted.</p>}
        {!asset && monthly > 0 && <p className="-mt-2 text-sm text-gray-600 sm:col-span-2">It loses about <span className="font-medium text-gray-900">{money(monthly)}</span> of value each month.</p>}
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="asset-notes">Notes</label>
          <textarea id="asset-notes" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20" />
        </div>
      </div>
    </Modal>
  )
}

type Action = 'assign' | 'return' | 'repair' | 'retire' | 'edit' | null

export function AssetDetailPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [action, setAction] = useState<Action>(null)
  const { data: asset, isLoading, error, refetch } = useQuery({ queryKey: ['asset', id], queryFn: () => officeApi.asset(id!) })
  const stats = useQuery({ queryKey: ['assets', 'stats'], queryFn: () => officeApi.assetStats() })
  const done = (msg: string) => { toast.success(msg); qc.invalidateQueries({ queryKey: ['asset', id] }); qc.invalidateQueries({ queryKey: ['assets'] }); setAction(null) }

  if (isLoading) return <PageSpinner />
  if (error || !asset) return <ErrorState error={error} title="Could not load this asset." onRetry={() => refetch()} />
  const manage = can('manage', 'assets') || can('edit', 'assets')
  const lifeUsed = asset.useful_life_months ? Math.min(100, Math.round((100 * (Number(asset.cost) - asset.book_value)) / Math.max(1, Number(asset.cost) - Number(asset.salvage_value)))) : 0

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to="/app/assets" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Office assets</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-gray-500">{asset.tag}</p>
          <h1 className="text-2xl font-bold text-gray-900">{asset.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-gray-500"><AssetStatusBadge status={asset.status} />
            {asset.employee && <span>With {asset.employee.name}</span>}{asset.category && <span>{asset.category}</span>}{asset.serial_number && <span>Serial {asset.serial_number}</span>}</p>
        </div>
        {manage && asset.status !== 'retired' && (
          <div className="flex flex-wrap gap-2">
            {asset.status === 'in_store' && <Button onClick={() => setAction('assign')}>Give to someone</Button>}
            {asset.status === 'assigned' && <Button onClick={() => setAction('return')}>Take back</Button>}
            {asset.status !== 'assigned' && <Button variant="secondary" onClick={() => setAction('repair')}>Log repair</Button>}
            <Button variant="secondary" onClick={() => setAction('edit')}>Edit</Button>
            {asset.status !== 'assigned' && <Button variant="ghost" onClick={() => setAction('retire')}>Retire</Button>}
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">Value</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <Row k="Bought" v={`${formatDate(asset.purchase_date)} for ${money(asset.cost)}`} />
            <Row k="Value now" v={money(asset.book_value)} strong />
            <Row k="Depreciated so far" v={money(asset.accumulated_depreciation)} />
            <Row k="Each month" v={money(asset.monthly_depreciation)} />
            <Row k="Value at the end" v={money(asset.salvage_value)} />
            <Row k="Useful life" v={`${asset.useful_life_months} months`} />
          </dl>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-label="Life used" aria-valuenow={lifeUsed} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-amber-500" style={{ width: `${lifeUsed}%` }} />
          </div>
          <p className="mt-1 text-xs text-gray-500">{lifeUsed}% of its value used{asset.last_depreciated_period ? `, last posted for ${asset.last_depreciated_period}` : ''}</p>
          {!asset.capitalized && <p className="mt-2 text-xs text-gray-500">Not in the books, so depreciation is tracked here only.</p>}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-4 lg:col-span-2">
          <h2 className="font-semibold text-gray-900">Who had it</h2>
          {(asset.assignments ?? []).length === 0 ? <p className="mt-3 text-sm text-gray-500">Never given out.</p> : (
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
              {asset.assignments!.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="font-medium text-gray-900">{a.employee?.name ?? 'Former staff'}</span>
                  <span className="text-gray-500">{formatDate(a.assigned_at)} to {a.returned_at ? formatDate(a.returned_at) : 'now'}
                    {(a.condition_out || a.condition_in) && <span className="text-gray-400"> ({[a.condition_out, a.condition_in].filter(Boolean).join(', then ')})</span>}</span>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mt-6 font-semibold text-gray-900">Repairs and upkeep</h2>
          {(asset.maintenance ?? []).length === 0 ? <p className="mt-3 text-sm text-gray-500">No repairs logged.</p> : (
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
              {asset.maintenance!.map((m) => (
                <li key={m.id} className="flex justify-between gap-2 py-2">
                  <span><span className="text-gray-500">{formatDate(m.date)}</span> <span className="text-gray-900">{m.description}</span>{m.vendor && <span className="text-gray-500"> by {m.vendor}</span>}</span>
                  <span className="tabular-nums text-gray-900">{Number(m.cost) ? money(m.cost) : ''}</span>
                </li>
              ))}
            </ul>
          )}
          {asset.notes && <><h2 className="mt-6 font-semibold text-gray-900">Notes</h2><p className="mt-2 whitespace-pre-line text-sm text-gray-700">{asset.notes}</p></>}
        </section>
      </div>

      <AssignModal open={action === 'assign'} onClose={() => setAction(null)} asset={asset} onDone={() => done('Asset handed over.')} />
      <ReturnModal open={action === 'return'} onClose={() => setAction(null)} asset={asset} onDone={() => done('Asset taken back.')} />
      <RepairModal open={action === 'repair'} onClose={() => setAction(null)} asset={asset} onDone={() => done('Repair logged.')} />
      <RetireModal open={action === 'retire'} onClose={() => setAction(null)} asset={asset} onDone={() => done('Asset retired.')} />
      <AssetFormModal open={action === 'edit'} onClose={() => setAction(null)} asset={asset} categories={stats.data?.categories ?? []} />
    </div>
  )
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className="flex justify-between gap-3"><dt className="text-gray-500">{k}</dt><dd className={`text-right tabular-nums ${strong ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{v}</dd></div>
}

function AssignModal({ open, onClose, asset, onDone }: { open: boolean; onClose: () => void; asset: Asset; onDone: () => void }) {
  const [emp, setEmp] = useState<EmployeeOption | null>(null)
  const [date, setDate] = useState(isoDate(new Date()))
  const [condition, setCondition] = useState('')
  const m = useMutation({ mutationFn: () => officeApi.assignAsset(asset.id, { employee_id: Number(emp!.id), date, condition: condition || undefined }), onSuccess: onDone, onError: (e) => toast.error(getErrorMessage(e)) })
  return (
    <Modal open={open} onClose={onClose} title={`Give ${asset.name} to someone`}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!emp} loading={m.isPending} onClick={() => m.mutate()}>Hand over</Button></>}>
      <div className="space-y-4">
        <AsyncCombobox<EmployeeOption> label="Staff member" endpoint="/employees" placeholder="Search staff…" value={emp} onChange={setEmp} getLabel={(e) => e.employee_code ? `${e.name} (${e.employee_code})` : e.name} />
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label="Condition" value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="e.g. New, small scratch on lid" />
      </div>
    </Modal>
  )
}

function ReturnModal({ open, onClose, asset, onDone }: { open: boolean; onClose: () => void; asset: Asset; onDone: () => void }) {
  const [date, setDate] = useState(isoDate(new Date()))
  const [condition, setCondition] = useState('')
  const [status, setStatus] = useState<'in_store' | 'repair'>('in_store')
  const m = useMutation({ mutationFn: () => officeApi.returnAsset(asset.id, { date, condition: condition || undefined, status }), onSuccess: onDone, onError: (e) => toast.error(getErrorMessage(e)) })
  return (
    <Modal open={open} onClose={onClose} title={`Take back ${asset.name}`} subtitle={asset.employee ? `From ${asset.employee.name}` : undefined}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Take back</Button></>}>
      <div className="space-y-4">
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label="Condition" value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="e.g. Good, battery weak" />
        <Select label="Where does it go?" value={status} onChange={(e) => setStatus(e.target.value as 'in_store' | 'repair')} options={[{ value: 'in_store', label: 'Back to store' }, { value: 'repair', label: 'Send for repair' }]} />
      </div>
    </Modal>
  )
}

function RepairModal({ open, onClose, asset, onDone }: { open: boolean; onClose: () => void; asset: Asset; onDone: () => void }) {
  const [f, setF] = useState({ date: isoDate(new Date()), description: '', vendor: '', cost: '', paid_from: 'cash', back_in_store: asset.status === 'repair' })
  const m = useMutation({
    mutationFn: () => officeApi.repairAsset(asset.id, { date: f.date, description: f.description, vendor: f.vendor || undefined, cost: f.cost ? Number(f.cost) : undefined, paid_from: f.paid_from, back_in_store: f.back_in_store }),
    onSuccess: onDone, onError: (e) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title={`Log a repair for ${asset.name}`}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.description.trim()} loading={m.isPending} onClick={() => m.mutate()}>Log repair</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="What was done *" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Replaced keyboard" /></div>
        <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <Input label="Done by" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} placeholder="Shop or technician" />
        <Input label="Cost" type="number" min="0" step="0.01" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} />
        <Select label="Paid from" value={f.paid_from} onChange={(e) => setF({ ...f, paid_from: e.target.value })} options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'payable', label: 'Owed to the shop' }]} />
        {asset.status === 'repair' && <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2"><input type="checkbox" className="rounded border-gray-300" checked={f.back_in_store} onChange={(e) => setF({ ...f, back_in_store: e.target.checked })} /> It is fixed: put it back in store</label>}
        {Number(f.cost) > 0 && <p className="text-xs text-gray-500 sm:col-span-2">The cost is posted as an office expense.</p>}
      </div>
    </Modal>
  )
}

function RetireModal({ open, onClose, asset, onDone }: { open: boolean; onClose: () => void; asset: Asset; onDone: () => void }) {
  const [date, setDate] = useState(isoDate(new Date()))
  const m = useMutation({ mutationFn: () => officeApi.retireAsset(asset.id, date), onSuccess: onDone, onError: (e) => toast.error(getErrorMessage(e)) })
  return (
    <Modal open={open} onClose={onClose} title={`Retire ${asset.name}?`}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>Retire asset</Button></>}>
      <div className="space-y-4 text-sm text-gray-700">
        <p>Use this when it is sold, lost or thrown away. It leaves the register{asset.capitalized ? ` and its remaining value of ${money(asset.book_value)} is written off as a loss` : ''}. This cannot be undone.</p>
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
    </Modal>
  )
}

function DepreciationPanel() {
  const qc = useQueryClient()
  const lastMonth = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })()
  const [period, setPeriod] = useState(lastMonth)
  const preview = useQuery({ queryKey: ['assets', 'dep-preview', period], queryFn: () => officeApi.depreciationPreview(period), enabled: !!period })
  const runs = useQuery({ queryKey: ['assets', 'dep-runs'], queryFn: () => officeApi.depreciationRuns() })
  const already = (runs.data ?? []).some((r) => r.period === period)
  const run = useMutation({
    mutationFn: () => officeApi.runDepreciation(period),
    onSuccess: () => { toast.success(`Depreciation posted for ${period}.`); qc.invalidateQueries({ queryKey: ['assets'] }); qc.invalidateQueries({ queryKey: ['asset'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <section className="rounded-xl border border-gray-200 bg-white lg:col-span-2">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-gray-100 px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Calculator className="h-4 w-4 text-gray-400" aria-hidden /> Monthly depreciation</h2>
            <p className="text-xs text-gray-500">Straight line: the same amount each month until the asset reaches its end value.</p>
          </div>
          <div className="flex items-end gap-2">
            <Input label="Month" type="month" value={period} max={isoDate(new Date()).slice(0, 7)} onChange={(e) => setPeriod(e.target.value)} />
            <Button loading={run.isPending} disabled={already || !preview.data?.total} onClick={() => run.mutate()}>{already ? 'Already posted' : 'Post to the books'}</Button>
          </div>
        </header>
        {preview.isLoading ? <PageSpinner /> : preview.error ? <ErrorState error={preview.error} title="Could not work out this month." onRetry={() => preview.refetch()} /> : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="px-4 py-2 font-medium">Asset</th><th className="px-4 py-2 text-right font-medium">Value now</th><th className="px-4 py-2 text-right font-medium">This month</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {preview.data!.lines.length === 0 && <tr><td colSpan={3} className="px-4 py-8 text-center text-gray-500">{already ? 'This month is already posted.' : 'Nothing to depreciate for this month.'}</td></tr>}
              {preview.data!.lines.map((l) => (
                <tr key={l.asset.id}><td className="px-4 py-2"><span className="font-mono text-xs text-gray-500">{l.asset.tag}</span> <span className="text-gray-900">{l.asset.name}</span></td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-600">{money(l.asset.book_value)}</td><td className="px-4 py-2 text-right tabular-nums text-gray-900">{money(l.amount)}</td></tr>
              ))}
            </tbody>
            {preview.data!.lines.length > 0 && <tfoot className="border-t border-gray-200 font-medium"><tr><td className="px-4 py-2" colSpan={2}>Total</td><td className="px-4 py-2 text-right tabular-nums">{money(preview.data!.total)}</td></tr></tfoot>}
          </table>
        )}
      </section>
      <section className="self-start rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900">Posted months</h2>
        {(runs.data ?? []).length === 0 ? <p className="mt-3 text-sm text-gray-500">Nothing posted yet.</p> : (
          <ul className="mt-3 divide-y divide-gray-100 text-sm">
            {runs.data!.map((r) => <li key={r.id} className="flex justify-between py-2"><span className="text-gray-900">{r.period} <span className="text-xs text-gray-500">{r.assets_count} assets</span></span><span className="tabular-nums">{money(r.total)}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  )
}
