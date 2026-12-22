import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { AlertTriangle, ArrowLeft, CheckCircle2, Factory, Play, Plus, Trash2, XCircle } from 'lucide-react'
import { apiClient } from '@/api/client'
import {
  productionApi, runStatus, personName, type Bom, type BomInput, type ProductBrief, type ProductionRun, type RunStatus,
} from '@/api/wholesale'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PersonSelect, useTeam } from '@/pages/office/officeUi'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'

const qty = (v: string | number | null | undefined) => Number(v ?? 0).toLocaleString(undefined, { maximumFractionDigits: 3 })
const RunBadge = ({ status }: { status: RunStatus }) => <Badge variant={runStatus[status].variant}>{runStatus[status].label}</Badge>

type View = 'runs' | 'boms'

/** Production: runs on the shop floor, and the recipes (bills of materials) behind them. */
export function ProductionPage() {
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'boms' ? 'boms' : 'runs'
  const { can } = usePermission()
  const [planning, setPlanning] = useState<Bom | null | 'blank'>(null)
  const [editing, setEditing] = useState<Bom | 'new' | null>(null)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Production</h1>
          <p className="text-sm text-gray-500">Turn materials into finished stock. Each run takes materials out and puts goods in at what they really cost.</p>
        </div>
        <div className="flex gap-2">
          {can('create', 'manufacturing') && view === 'boms' && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>New bill of materials</Button>}
          {can('create', 'manufacturing') && view === 'runs' && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setPlanning('blank')}>Plan a run</Button>}
        </div>
      </div>
      <Tabs<View> label="Production" value={view} onChange={(v) => setParams(v === 'boms' ? { view: 'boms' } : {})}
                  tabs={[['runs', 'Production runs'], ['boms', 'Bills of materials']]} />
      {view === 'runs' ? <RunList /> : <BomList onEdit={setEditing} onPlan={setPlanning} />}
      <BomEditor bom={editing} onClose={() => setEditing(null)} />
      <PlanModal preset={planning} onClose={() => setPlanning(null)} />
    </div>
  )
}

function RunList() {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['production', status, page],
    queryFn: () => productionApi.runs({ status: status || undefined, page }),
    placeholderData: keepPreviousData,
  })
  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load production runs." onRetry={() => refetch()} />
  const s = data.summary

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Planned" value={String(s.draft)} />
        <Stat label="In production" value={String(s.in_progress)} tone={s.in_progress ? 'info' : undefined} />
        <Stat label="Runs finished this month" value={String(s.done_month)} />
        <Stat label="Made this month, at cost" value={money(s.value_month)} />
      </div>
      <div className="ml-auto w-48">
        <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} placeholder="All runs"
                options={(Object.keys(runStatus) as RunStatus[]).map((k) => ({ value: k, label: runStatus[k].label }))} />
      </div>
      {data.data.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-12 text-center text-sm text-gray-500">
          <Factory className="mx-auto mb-3 h-8 w-8 text-gray-300" aria-hidden="true" />
          No production runs yet. Set up a bill of materials, then plan a run from it.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="px-4 py-2.5">Run</th><th className="px-4 py-2.5">Making</th><th className="px-4 py-2.5 text-right">Quantity</th>
                <th className="px-4 py-2.5">When</th><th className="px-4 py-2.5">Who</th><th className="px-4 py-2.5 text-right">Unit cost</th><th className="px-4 py-2.5">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.data.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium"><Link to={`/app/production/${r.id}`} className="text-primary-700 hover:underline">{r.number}</Link></td>
                  <td className="px-4 py-3">{r.product?.name}<span className="block text-xs text-gray-400">{r.warehouse?.name}</span></td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.status === 'completed' ? <>{qty(r.produced_quantity)}<span className="text-gray-400"> / {qty(r.quantity)}</span></> : qty(r.quantity)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {r.completed_at ? `Done ${formatDate(r.completed_at, 'MMM d')}` : r.planned_for ? formatDate(r.planned_for, 'EEE, MMM d') : 'Not set'}
                  </td>
                  <td className="px-4 py-3 text-gray-600">{r.assignee ? personName(r.assignee) : '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.status === 'completed' ? money(r.unit_cost) : '—'}</td>
                  <td className="px-4 py-3"><RunBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.meta.last_page > 1 && (
            <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2 text-sm text-gray-500">
              <span>Page {data.meta.current_page} of {data.meta.last_page}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                <Button size="sm" variant="secondary" disabled={page >= data.meta.last_page} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'info' | 'warning' }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone === 'info' ? 'text-blue-700' : tone === 'warning' ? 'text-amber-700' : 'text-gray-900'}`}>{value}</p>
    </div>
  )
}

function BomList({ onEdit, onPlan }: { onEdit: (b: Bom) => void; onPlan: (b: Bom) => void }) {
  const { can } = usePermission()
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ['boms'], queryFn: () => productionApi.boms() })
  if (isLoading) return <PageSpinner />
  if (error) return <ErrorState error={error} title="Could not load bills of materials." onRetry={() => refetch()} />
  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-white p-12 text-center text-sm text-gray-500">
        A bill of materials lists what one batch needs: the materials, how much of each, and any labour or packing cost.
      </div>
    )
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data.map((b) => (
        <article key={b.id} className={`flex flex-col rounded-xl border bg-white ${b.active ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70'}`}>
          <div className="border-b border-gray-100 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold text-gray-900">{b.product?.name}</h2>
              {!b.active && <Badge size="sm">Not in use</Badge>}
            </div>
            <p className="text-xs text-gray-500">{b.name} · one batch makes {qty(b.output_quantity)}</p>
          </div>
          <ul className="flex-1 space-y-1 px-4 py-3 text-sm">
            {b.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-2"><span className="text-gray-700">{l.product?.name}</span><span className="tabular-nums text-gray-500">{qty(l.quantity)}</span></li>
            ))}
            {Number(b.extra_cost) > 0 && <li className="flex justify-between gap-2 text-gray-500"><span>Labour and other costs</span><span className="tabular-nums">{money(b.extra_cost)}</span></li>}
          </ul>
          <div className="grid grid-cols-3 gap-2 border-t border-gray-100 bg-gray-50 px-4 py-3 text-center">
            <div><p className="text-[11px] text-gray-500">Cost each</p><p className="font-semibold tabular-nums">{money(b.cost.per_unit)}</p></div>
            <div><p className="text-[11px] text-gray-500">Sells at</p><p className="font-semibold tabular-nums">{money(b.cost.sell_price)}</p></div>
            <div><p className="text-[11px] text-gray-500">Margin</p>
              <p className={`font-semibold tabular-nums ${b.cost.margin !== null && b.cost.margin < 15 ? 'text-red-600' : 'text-green-700'}`}>{b.cost.margin === null ? '—' : `${b.cost.margin}%`}</p></div>
          </div>
          {can('create', 'manufacturing') && (
            <div className="flex justify-end gap-2 px-4 py-3">
              <Button size="sm" variant="secondary" onClick={() => onEdit(b)}>Edit</Button>
              {b.active && <Button size="sm" icon={<Play className="h-3.5 w-3.5" />} onClick={() => onPlan(b)}>Plan a run</Button>}
            </div>
          )}
        </article>
      ))}
    </div>
  )
}

interface ProductOpt extends ProductBrief { stock_quantity?: number | string; type?: string }
interface MatLine { key: number; product: ProductOpt | null; quantity: string }
let k = 0

function BomEditor({ bom, onClose }: { bom: Bom | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient()
  const existing = bom && bom !== 'new' ? bom : null
  const [product, setProduct] = useState<ProductOpt | null>(null)
  const [f, setF] = useState({ name: '', output: '1', extra: '0', notes: '', active: true })
  const [lines, setLines] = useState<MatLine[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!bom) return
    setProduct(existing?.product ?? null)
    setF({ name: existing?.name ?? '', output: existing ? String(Number(existing.output_quantity)) : '1', extra: existing ? String(Number(existing.extra_cost)) : '0', notes: existing?.notes ?? '', active: existing?.active ?? true })
    setLines(existing ? existing.lines.map((l) => ({ key: ++k, product: l.product ?? null, quantity: String(Number(l.quantity)) })) : [{ key: ++k, product: null, quantity: '' }])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bom])

  const cost = useMemo(() => {
    const materials = lines.reduce((s, l) => s + (l.product ? Number(l.quantity || 0) * Number(l.product.cost_price ?? 0) : 0), 0)
    const batch = materials + Number(f.extra || 0)
    return { materials, batch, each: Number(f.output) > 0 ? batch / Number(f.output) : 0 }
  }, [lines, f.extra, f.output])

  const save = useMutation({
    mutationFn: () => {
      const input: BomInput = {
        product_id: Number(product!.id), name: f.name || `${product!.name} batch`, output_quantity: Number(f.output) || 1,
        extra_cost: Number(f.extra) || 0, notes: f.notes || null, active: f.active,
        lines: lines.filter((l) => l.product && Number(l.quantity) > 0).map((l) => ({ product_id: Number(l.product!.id), quantity: Number(l.quantity) })),
      }
      return productionApi.saveBom(input, existing?.id)
    },
    onSuccess: () => { toast.success('Bill of materials saved.'); qc.invalidateQueries({ queryKey: ['boms'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not save.')),
  })
  const remove = useMutation({
    mutationFn: () => productionApi.deleteBom(existing!.id),
    onSuccess: () => { toast.success('Deleted.'); qc.invalidateQueries({ queryKey: ['boms'] }); setConfirmDelete(false); onClose() },
    onError: (e) => { toast.error(getErrorMessage(e)); setConfirmDelete(false) },
  })

  const submit = () => {
    if (!product) { toast.error('Choose the product this makes.'); return }
    if (!lines.some((l) => l.product && Number(l.quantity) > 0)) { toast.error('Add at least one material.'); return }
    save.mutate()
  }
  const setLine = (key: number, patch: Partial<MatLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  return (
    <Modal open={!!bom} onClose={onClose} size="2xl" title={existing ? `Edit ${existing.name}` : 'New bill of materials'}
           subtitle="What one batch needs. Costs use each material's current average cost."
           footer={<div className="flex w-full items-center justify-between gap-2">
             {existing ? <Button variant="ghost" className="text-red-600" onClick={() => setConfirmDelete(true)}>Delete</Button> : <span />}
             <div className="flex gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></div>
           </div>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <AsyncCombobox<ProductOpt> label="Makes *" endpoint="/products" params={{ status: 'active', type: 'standard' }} value={product} onChange={setProduct}
                                     getLabel={(p) => p.name} getDescription={(p) => `Sells at ${money(p.sell_price)}`} placeholder="Search products…" />
          <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={product ? `${product.name} batch` : 'e.g. Standard batch'} />
          <Input label="One batch makes" type="number" min="0" step="any" value={f.output} onChange={(e) => setF({ ...f, output: e.target.value })} />
          <Input label="Labour and other costs per batch" type="number" min="0" step="any" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} />
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-gray-700">Materials</p>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={l.key} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <AsyncCombobox<ProductOpt> ariaLabel={`Material ${i + 1}`} endpoint="/products" params={{ status: 'active', type: 'standard' }}
                                             value={l.product} onChange={(p) => setLine(l.key, { product: p })} placeholder="Search materials…"
                                             getLabel={(p) => p.name} getDescription={(p) => `Cost ${money(p.cost_price)}${p.stock_quantity !== undefined ? ` · in stock ${qty(p.stock_quantity)}` : ''}`} />
                </div>
                <div className="w-28 shrink-0">
                  <Input aria-label={`Quantity, material ${i + 1}`} type="number" min="0" step="any" value={l.quantity} placeholder="Qty"
                         onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                </div>
                <span className="w-24 pt-2 text-right text-sm tabular-nums text-gray-500">{l.product ? money(Number(l.quantity || 0) * Number(l.product.cost_price ?? 0)) : ''}</span>
                <Button variant="ghost" size="sm" aria-label={`Remove material ${i + 1}`} className="mt-0.5"
                        onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [{ key: ++k, product: null, quantity: '' }]))}>
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            ))}
          </div>
          <Button variant="secondary" size="sm" className="mt-2" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((ls) => [...ls, { key: ++k, product: null, quantity: '' }])}>Add material</Button>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-lg bg-gray-50 p-3 text-center text-sm">
          <div><p className="text-xs text-gray-500">Materials</p><p className="font-semibold tabular-nums">{money(cost.materials)}</p></div>
          <div><p className="text-xs text-gray-500">One batch</p><p className="font-semibold tabular-nums">{money(cost.batch)}</p></div>
          <div><p className="text-xs text-gray-500">Each</p><p className="font-semibold tabular-nums">{money(cost.each)}</p></div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="h-4 w-4 rounded border-gray-300" /> In use
        </label>
      </div>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => remove.mutate()} loading={remove.isPending}
                     title="Delete this bill of materials?" confirmLabel="Delete">Past production runs keep their records.</ConfirmDialog>
    </Modal>
  )
}

function PlanModal({ preset, onClose }: { preset: Bom | null | 'blank'; onClose: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const team = useTeam()
  const boms = useQuery({ queryKey: ['boms'], queryFn: () => productionApi.boms(), enabled: !!preset })
  const warehouses = useQuery({
    queryKey: ['options', '/warehouses'], enabled: !!preset,
    queryFn: () => apiClient.get('/warehouses', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string; is_default?: boolean }>),
  })
  const [f, setF] = useState({ bom: '', warehouse: '', quantity: '', date: '', notes: '' })
  const [who, setWho] = useState<number | null>(null)

  useEffect(() => {
    if (!preset) return
    const bom = preset !== 'blank' ? preset : null
    setF({ bom: bom ? String(bom.id) : '', warehouse: '', quantity: bom ? String(Number(bom.output_quantity)) : '', date: new Date().toISOString().slice(0, 10), notes: '' })
    setWho(null)
  }, [preset])
  useEffect(() => {
    if (preset && !f.warehouse && warehouses.data?.length) {
      setF((x) => ({ ...x, warehouse: String((warehouses.data.find((w) => w.is_default) ?? warehouses.data[0]).id) }))
    }
  }, [preset, warehouses.data, f.warehouse])

  const bom = boms.data?.find((b) => String(b.id) === f.bom)
  const factor = bom ? Number(f.quantity || 0) / Math.max(Number(bom.output_quantity), 0.001) : 0

  const plan = useMutation({
    mutationFn: () => productionApi.plan({
      bom_id: Number(f.bom), warehouse_id: Number(f.warehouse), quantity: Number(f.quantity),
      planned_for: f.date || null, assigned_to: who, notes: f.notes || null,
    }),
    onSuccess: (run) => { toast.success(`${run.number} planned.`); qc.invalidateQueries({ queryKey: ['production'] }); onClose(); navigate(`/app/production/${run.id}`) },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not plan the run.')),
  })

  return (
    <Modal open={!!preset} onClose={onClose} size="lg" title="Plan a production run"
           footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button>
             <Button loading={plan.isPending} disabled={!f.bom || !f.warehouse || !(Number(f.quantity) > 0)} onClick={() => plan.mutate()}>Plan run</Button></div>}>
      <div className="space-y-3">
        <Select label="What to make" value={f.bom} onChange={(e) => {
          const b = boms.data?.find((x) => String(x.id) === e.target.value)
          setF({ ...f, bom: e.target.value, quantity: b ? String(Number(b.output_quantity)) : f.quantity })
        }} placeholder="Choose a bill of materials" options={(boms.data ?? []).filter((b) => b.active).map((b) => ({ value: String(b.id), label: `${b.product?.name} (${b.name})` }))} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="How many" type="number" min="0" step="any" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
          <Select label="Warehouse" value={f.warehouse} onChange={(e) => setF({ ...f, warehouse: e.target.value })}
                  options={(warehouses.data ?? []).map((w) => ({ value: String(w.id), label: w.name }))} />
          <Input label="Planned for" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <PersonSelect label="Who makes it" value={who} onChange={setWho} team={team} />
        </div>
        {bom && factor > 0 && (
          <div className="rounded-lg bg-gray-50 p-3 text-sm">
            <p className="mb-1 text-xs font-medium text-gray-500">Materials this run takes</p>
            <ul className="space-y-0.5">
              {bom.lines.map((l) => <li key={l.id} className="flex justify-between"><span>{l.product?.name}</span><span className="tabular-nums">{qty(Number(l.quantity) * factor)}</span></li>)}
            </ul>
            <p className="mt-2 border-t border-gray-200 pt-2 text-gray-600">Expected cost {money(bom.cost.batch * factor)}, about {money(bom.cost.per_unit)} each.</p>
          </div>
        )}
        <Input label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </div>
    </Modal>
  )
}

/** One production run: materials, shortages, start and finish. */
export function ProductionRunPage() {
  const { id } = useParams()
  const qc = useQueryClient()
  const { can } = usePermission()
  const { data: run, isLoading, error, refetch } = useQuery({ queryKey: ['production-run', id], queryFn: () => productionApi.run(id!) })
  const [finishing, setFinishing] = useState(false)
  const [cancelling, setCancelling] = useState(false)

  const refresh = () => { qc.invalidateQueries({ queryKey: ['production-run', id] }); qc.invalidateQueries({ queryKey: ['production'] }) }
  const start = useMutation({
    mutationFn: () => productionApi.start(run!.id),
    onSuccess: () => { toast.success('Production started.'); refresh() },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const cancel = useMutation({
    mutationFn: () => productionApi.cancel(run!.id),
    onSuccess: () => { toast.success('Run cancelled.'); setCancelling(false); refresh() },
    onError: (e) => { toast.error(getErrorMessage(e)); setCancelling(false) },
  })

  if (isLoading) return <PageSpinner />
  if (error || !run) return <ErrorState error={error} title="Could not load this run." onRetry={() => refetch()} />
  const open = run.status === 'draft' || run.status === 'in_progress'
  const shortages = run.shortages ?? []

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link to="/app/production" className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Production</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-3"><h1 className="text-2xl font-bold text-gray-900">{run.number}</h1><RunBadge status={run.status} /></div>
          <p className="mt-1 text-gray-600">{qty(run.quantity)} × {run.product?.name} in {run.warehouse?.name}
            {run.assignee ? `, made by ${personName(run.assignee)}` : ''}{run.planned_for ? `, planned for ${formatDate(run.planned_for, 'EEE, MMM d')}` : ''}</p>
        </div>
        {open && (
          <div className="flex flex-wrap gap-2">
            {can('delete', 'manufacturing') && <Button variant="secondary" icon={<XCircle className="h-4 w-4" />} onClick={() => setCancelling(true)}>Cancel run</Button>}
            {run.status === 'draft' && can('edit', 'manufacturing') && (
              <Button variant="secondary" icon={<Play className="h-4 w-4" />} loading={start.isPending} disabled={shortages.length > 0} onClick={() => start.mutate()}>Start</Button>
            )}
            {can('approve', 'manufacturing') && <Button icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setFinishing(true)}>Finish and add to stock</Button>}
          </div>
        )}
      </div>

      {open && shortages.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Not enough material in {run.warehouse?.name} to make this.</p>
            <ul className="mt-1 list-disc pl-5">{shortages.map((s) => <li key={s.product_id}>{s.name}: needs {qty(s.needed)}, has {qty(s.available)} (short {qty(s.short)})</li>)}</ul>
            <p className="mt-1">Buy or move stock in, or plan a smaller run. If you made fewer, finish the run with the amounts really made and used.</p>
          </div>
        </div>
      )}

      {run.status === 'completed' && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Made" value={`${qty(run.produced_quantity)} of ${qty(run.quantity)}`} />
          <Stat label="Materials used" value={money(run.material_cost)} />
          <Stat label="Labour and other" value={money(run.extra_cost)} />
          <Stat label="Cost each" value={money(run.unit_cost)} />
        </div>
      )}

      <Card padding="none">
        <div className="px-6 pt-5"><CardHeader title="Materials" subtitle={run.status === 'completed' ? 'What this run used, at the cost it was taken out at.' : 'Taken out of stock when the run is finished.'} /></div>
        <div className="overflow-x-auto p-6 pt-3">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs text-gray-500"><tr><th className="pb-2">Material</th><th className="pb-2 text-right">Planned</th>
              {run.status === 'completed' && <><th className="pb-2 text-right">Used</th><th className="pb-2 text-right">Cost</th></>}</tr></thead>
            <tbody className="divide-y divide-gray-100">
              {(run.lines ?? []).map((l) => (
                <tr key={l.id}>
                  <td className="py-2">{l.product?.name}</td>
                  <td className="py-2 text-right tabular-nums">{qty(l.quantity)}</td>
                  {run.status === 'completed' && <>
                    <td className={`py-2 text-right tabular-nums ${Number(l.used_quantity) > Number(l.quantity) ? 'text-amber-700' : ''}`}>{qty(l.used_quantity)}</td>
                    <td className="py-2 text-right tabular-nums">{money(Number(l.used_quantity) * Number(l.unit_cost))}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {run.notes && <Card><CardBody><p className="text-sm text-gray-700">{run.notes}</p></CardBody></Card>}

      <FinishModal run={finishing ? run : null} onClose={() => setFinishing(false)} onDone={refresh} />
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onConfirm={() => cancel.mutate()} loading={cancel.isPending}
                     title={`Cancel ${run.number}?`} confirmLabel="Cancel run">Nothing has been taken out of stock yet.</ConfirmDialog>
    </div>
  )
}

function FinishModal({ run, onClose, onDone }: { run: ProductionRun | null; onClose: () => void; onDone: () => void }) {
  const [made, setMade] = useState('')
  const [extra, setExtra] = useState('')
  const [used, setUsed] = useState<Record<number, string>>({})
  useEffect(() => {
    if (!run) return
    setMade(String(Number(run.quantity)))
    setExtra(String(Number(run.extra_cost)))
    setUsed(Object.fromEntries((run.lines ?? []).map((l) => [l.id, String(Number(l.quantity))])))
  }, [run])

  const finish = useMutation({
    mutationFn: () => productionApi.complete(run!.id, {
      produced_quantity: Number(made), extra_cost: Number(extra) || 0,
      lines: (run!.lines ?? []).map((l) => ({ id: l.id, used_quantity: Number(used[l.id] ?? l.quantity) || 0 })),
    }),
    onSuccess: (res) => { toast.success(res.message); onDone(); onClose() },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not finish the run.')),
  })
  if (!run) return null
  const materials = (run.lines ?? []).reduce((s, l) => s + (Number(used[l.id] ?? 0) * Number(l.product?.cost_price ?? 0)), 0)
  const each = Number(made) > 0 ? (materials + Number(extra || 0)) / Number(made) : 0

  return (
    <Modal open={!!run} onClose={onClose} size="lg" title={`Finish ${run.number}`} subtitle="Enter what was actually made and used. Waste shows up as a higher cost each."
           footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Back</Button>
             <Button loading={finish.isPending} disabled={!(Number(made) > 0)} onClick={() => finish.mutate()}>Add {qty(made)} to stock</Button></div>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={`${run.product?.name} made`} type="number" min="0" step="any" value={made} onChange={(e) => setMade(e.target.value)} />
          <Input label="Labour and other costs" type="number" min="0" step="any" value={extra} onChange={(e) => setExtra(e.target.value)} />
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-gray-700">Materials used</p>
          <div className="space-y-2">
            {(run.lines ?? []).map((l) => (
              <div key={l.id} className="flex items-center gap-3">
                <label htmlFor={`used-${l.id}`} className="flex-1 text-sm text-gray-700">{l.product?.name}<span className="ml-1 text-xs text-gray-400">planned {qty(l.quantity)}</span></label>
                <div className="w-28 shrink-0"><Input id={`used-${l.id}`} type="number" min="0" step="any" value={used[l.id] ?? ''} onChange={(e) => setUsed({ ...used, [l.id]: e.target.value })} /></div>
              </div>
            ))}
          </div>
        </div>
        <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Cost each about <strong>{money(each)}</strong> (materials {money(materials)} + other {money(Number(extra || 0))}).</p>
      </div>
    </Modal>
  )
}
