import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Tags, Trash2, Users } from 'lucide-react'
import { priceListApi, type PriceList, type PriceListInput, type ProductBrief } from '@/api/wholesale'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage, money } from '@/utils/format'

const qty = (v: string | number) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })

/** Price lists: what each customer group pays. The till, orders and quotes pick them up by themselves. */
export function PriceListsPage() {
  const { can } = usePermission()
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ['price-lists'], queryFn: priceListApi.list })
  const [editing, setEditing] = useState<PriceList | 'new' | null>(null)

  if (isLoading) return <PageSpinner />
  if (error) return <ErrorState error={error} title="Could not load price lists." onRetry={() => refetch()} />

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Price lists</h1>
          <p className="max-w-2xl text-sm text-gray-500">Give a customer group its own prices: a set price per product, a lower price from a quantity, and a discount on everything else. Set the group on the customer's page.</p>
        </div>
        {can('create', 'price_lists') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>New price list</Button>}
      </div>

      {data.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-12 text-center text-sm text-gray-500">
          <Tags className="mx-auto mb-3 h-8 w-8 text-gray-300" aria-hidden="true" />
          No price lists yet. Make one for your dealers or wholesale buyers.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((l) => (
            <article key={l.id} className={`flex flex-col rounded-xl border bg-white ${l.active ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70'}`}>
              <div className="border-b border-gray-100 px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-gray-900">{l.name}</h2>
                  {!l.active && <Badge size="sm">Off</Badge>}
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {l.customer_group ? <>Group “{l.customer_group}”, {l.customers_count} {l.customers_count === 1 ? 'customer' : 'customers'}</> : 'No customer group yet'}
                </p>
              </div>
              <ul className="flex-1 space-y-1 px-4 py-3 text-sm">
                {l.items.slice(0, 6).map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span className="text-gray-700">{i.product?.name}{Number(i.min_quantity) > 1 && <span className="text-xs text-gray-400"> from {qty(i.min_quantity)}</span>}</span>
                    <span className="tabular-nums"><span className="mr-1.5 text-xs text-gray-400 line-through">{money(i.product?.sell_price)}</span>{money(i.price)}</span>
                  </li>
                ))}
                {l.items.length > 6 && <li className="text-xs text-gray-400">and {l.items.length - 6} more</li>}
                {Number(l.discount_percent) > 0 && <li className="pt-1 text-gray-600">{Number(l.discount_percent)}% off everything else</li>}
                {l.items.length === 0 && Number(l.discount_percent) === 0 && <li className="text-gray-400">No prices set yet.</li>}
              </ul>
              {can('edit', 'price_lists') && <div className="flex justify-end px-4 py-3"><Button size="sm" variant="secondary" onClick={() => setEditing(l)}>Edit</Button></div>}
            </article>
          ))}
        </div>
      )}
      <PriceListEditor list={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

interface ProductOpt extends ProductBrief { id: number }
interface Row { key: number; product: ProductOpt | null; min: string; price: string }
let k = 0
const blankRow = (): Row => ({ key: ++k, product: null, min: '1', price: '' })

function PriceListEditor({ list, onClose }: { list: PriceList | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient()
  const existing = list && list !== 'new' ? list : null
  const groups = useQuery({ queryKey: ['customer-groups'], queryFn: priceListApi.groups, enabled: !!list })
  const [f, setF] = useState({ name: '', group: '', discount: '0', active: true, notes: '' })
  const [rows, setRows] = useState<Row[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!list) return
    setF({ name: existing?.name ?? '', group: existing?.customer_group ?? '', discount: existing ? String(Number(existing.discount_percent)) : '0', active: existing?.active ?? true, notes: existing?.notes ?? '' })
    setRows(existing?.items.length
      ? existing.items.map((i) => ({ key: ++k, product: (i.product as ProductOpt) ?? null, min: String(Number(i.min_quantity)), price: String(Number(i.price)) }))
      : [blankRow()])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])

  const save = useMutation({
    mutationFn: () => {
      const input: PriceListInput = {
        name: f.name.trim(), customer_group: f.group.trim() || null, discount_percent: Number(f.discount) || 0, active: f.active, notes: f.notes || null,
        items: rows.filter((r) => r.product && r.price !== '').map((r) => ({ product_id: r.product!.id, min_quantity: Number(r.min) || 1, price: Number(r.price) })),
      }
      return priceListApi.save(input, existing?.id)
    },
    onSuccess: () => { toast.success('Price list saved.'); qc.invalidateQueries({ queryKey: ['price-lists'] }); onClose() },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not save.')),
  })
  const remove = useMutation({
    mutationFn: () => priceListApi.remove(existing!.id),
    onSuccess: () => { toast.success('Deleted.'); qc.invalidateQueries({ queryKey: ['price-lists'] }); setConfirmDelete(false); onClose() },
    onError: (e) => { toast.error(getErrorMessage(e)); setConfirmDelete(false) },
  })
  const setRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  return (
    <Modal open={!!list} onClose={onClose} size="2xl" title={existing ? `Edit ${existing.name}` : 'New price list'}
           footer={<div className="flex w-full items-center justify-between gap-2">
             {existing ? <Button variant="ghost" className="text-red-600" onClick={() => setConfirmDelete(true)}>Delete</Button> : <span />}
             <div className="flex gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button>
               <Button loading={save.isPending} disabled={!f.name.trim()} onClick={() => save.mutate()}>Save</Button></div>
           </div>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Dealer prices" />
          <div>
            <Input label="Customer group" list="customer-groups" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} placeholder="e.g. Dealer" />
            <datalist id="customer-groups">{(groups.data ?? []).map((g) => <option key={g.customer_group} value={g.customer_group}>{g.customers} customers</option>)}</datalist>
          </div>
          <Input label="Other products, % off" type="number" min="0" max="100" step="any" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} />
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-gray-700">Set prices</p>
          <p className="mb-2 text-xs text-gray-500">Add the same product again with a higher “from quantity” for a bulk price.</p>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={r.key} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <AsyncCombobox<ProductOpt> ariaLabel={`Product ${i + 1}`} endpoint="/products" params={{ status: 'active' }} value={r.product}
                                             onChange={(p) => setRow(r.key, { product: p })} getLabel={(p) => p.name}
                                             getDescription={(p) => `Normal price ${money(p.sell_price)}`} placeholder="Search products…" />
                </div>
                <div className="w-24 shrink-0">
                  <Input aria-label={`From quantity, product ${i + 1}`} type="number" min="1" step="any" value={r.min} onChange={(e) => setRow(r.key, { min: e.target.value })} placeholder="From" />
                </div>
                <div className="w-28 shrink-0">
                  <Input aria-label={`Price, product ${i + 1}`} type="number" min="0" step="any" value={r.price} onChange={(e) => setRow(r.key, { price: e.target.value })}
                         placeholder={r.product?.sell_price ? String(Number(r.product.sell_price)) : 'Price'} />
                </div>
                <Button variant="ghost" size="sm" aria-label={`Remove product ${i + 1}`} className="mt-0.5" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [blankRow()]))}>
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            ))}
          </div>
          <Button variant="secondary" size="sm" className="mt-2" icon={<Plus className="h-4 w-4" />} onClick={() => setRows((rs) => [...rs, blankRow()])}>Add price</Button>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="h-4 w-4 rounded border-gray-300" /> In use
        </label>
      </div>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => remove.mutate()} loading={remove.isPending}
                     title={`Delete ${existing?.name ?? 'this price list'}?`} confirmLabel="Delete">Customers in the group go back to normal prices. Past orders keep their prices.</ConfirmDialog>
    </Modal>
  )
}
