import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { apiClient } from '@/api/client'
import { purchasingApi, type PoInput, type Supplier } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { getErrorMessage, money } from '@/utils/format'

interface ProductOpt { id: number; name: string; sku?: string; cost_price: string; stock_quantity?: number | string; reorder_level?: string | number }
interface Line { key: number; product: ProductOpt | null; quantity: string; unit_cost: string }

let lineKey = 0
const newLine = (): Line => ({ key: ++lineKey, product: null, quantity: '1', unit_cost: '' })
const today = () => new Date().toISOString().slice(0, 10)

export function PurchaseOrderFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const submitting = useRef(false)
  const [supplier, setSupplier] = useState<Supplier | null>(null)
  const [warehouse, setWarehouse] = useState('')
  const [orderDate, setOrderDate] = useState(today())
  const [expected, setExpected] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>(() => [newLine()])

  const { data: warehouses = [] } = useQuery({
    queryKey: ['options', '/warehouses'],
    queryFn: () => apiClient.get('/warehouses', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>),
  })

  // Coming from a supplier's page: start with that supplier.
  const preset = params.get('supplier')
  useQuery({
    queryKey: ['supplier', preset],
    enabled: !!preset && !id,
    queryFn: () => apiClient.get(`/suppliers/${preset}`).then((r) => { setSupplier(r.data.data as Supplier); return r.data.data as Supplier }),
  })

  const { data: existing, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['purchase-order', id], queryFn: () => purchasingApi.order(id!), enabled: !!id })
  useEffect(() => {
    if (!existing) return
    setSupplier(existing.supplier ?? null)
    setWarehouse(String(existing.warehouse_id))
    setOrderDate(existing.order_date.slice(0, 10))
    setExpected(existing.expected_date?.slice(0, 10) ?? '')
    setNotes(existing.notes ?? '')
    setLines((existing.items ?? []).map((i) => ({
      key: ++lineKey, product: { id: i.product_id, name: i.name, sku: i.sku, cost_price: i.unit_cost },
      quantity: String(Number(i.quantity)), unit_cost: i.unit_cost,
    })))
  }, [existing])

  const total = useMemo(() => lines.reduce((s, l) => {
    if (!l.product) return s
    const cost = l.unit_cost === '' ? Number(l.product.cost_price) : Number(l.unit_cost)
    return s + Number(l.quantity) * cost
  }, 0), [lines])

  const save = useMutation({
    mutationFn: () => {
      const payload: PoInput = {
        supplier_id: Number(supplier!.id),
        warehouse_id: warehouse ? Number(warehouse) : null,
        order_date: orderDate, expected_date: expected || null, notes: notes || undefined,
        items: lines.filter((l) => l.product).map((l) => ({
          product_id: Number(l.product!.id), quantity: Number(l.quantity),
          unit_cost: l.unit_cost === '' ? undefined : Number(l.unit_cost),
        })),
      }
      return id ? purchasingApi.updateOrder(Number(id), payload) : purchasingApi.createOrder(payload)
    },
    onSuccess: (po) => {
      toast.success(id ? 'Purchase order updated.' : `${po.number} sent for approval.`)
      qc.invalidateQueries({ queryKey: ['purchase-orders'] })
      qc.invalidateQueries({ queryKey: ['purchase-order', String(po.id)] })
      navigate(`/app/purchase-orders/${po.id}`)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not save the purchase order.')),
    onSettled: () => { submitting.current = false },
  })

  const submit = () => {
    if (submitting.current || save.isPending) return
    if (!supplier) { toast.error('Choose a supplier.'); return }
    if (!lines.some((l) => l.product)) { toast.error('Add at least one product.'); return }
    submitting.current = true
    save.mutate()
  }

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  if (id && isLoading) return <PageSpinner />
  if (id && error) return <ErrorState error={error} title="Could not load this purchase order." onRetry={() => refetch()} retrying={isFetching} />
  if (existing && existing.status !== 'pending') return <p className="text-sm text-gray-600">Only purchase orders waiting for approval can be edited.</p>

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <button type="button" onClick={() => navigate('/app/purchase-orders')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to purchase orders
      </button>
      <h1 className="text-2xl font-bold text-gray-900">{id ? `Edit ${existing?.number ?? ''}` : 'New purchase order'}</h1>

      <Card>
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <AsyncCombobox<Supplier>
            label="Supplier *" endpoint="/suppliers" placeholder="Search suppliers…" params={{ status: 'active' }}
            value={supplier} onChange={setSupplier} getLabel={(s) => s.name}
            getDescription={(s) => [s.phone, s.payment_terms_days ? `${s.payment_terms_days} days` : 'pays on delivery'].filter(Boolean).join(' · ')}
          />
          <Select label="Deliver to" value={warehouse} onChange={(e) => setWarehouse(e.target.value)} placeholder="Default warehouse"
                  options={warehouses.map((w) => ({ value: String(w.id), label: w.name }))} />
          <Input label="Order date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          <Input label="Expected delivery" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
        </CardBody>
      </Card>

      <Card padding="none">
        <div className="px-6 pt-5"><CardHeader title="What to order" subtitle="Unit cost starts at the product's current cost; change it to the supplier's price." /></div>
        <div className="overflow-x-auto p-6 pt-3">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr><th className="pb-2">Product</th><th className="w-28 pb-2">Quantity</th><th className="w-36 pb-2">Unit cost</th>
                <th className="w-32 pb-2 text-right">Line total</th><th className="w-10"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="align-top">
              {lines.map((l, i) => {
                const cost = l.unit_cost === '' ? Number(l.product?.cost_price ?? 0) : Number(l.unit_cost)
                return (
                  <tr key={l.key}>
                    <td className="py-1 pr-2">
                      <AsyncCombobox<ProductOpt>
                        endpoint="/products" ariaLabel={`Product, line ${i + 1}`} placeholder="Search products…" params={{ type: 'standard', status: 'active' }}
                        value={l.product} onChange={(p) => setLine(l.key, { product: p, unit_cost: '' })}
                        getLabel={(p) => (p.sku ? `${p.name} (${p.sku})` : p.name)}
                        getDescription={(p) => `Cost ${money(p.cost_price)}${p.stock_quantity !== undefined ? ` · in stock ${Number(p.stock_quantity)}` : ''}`}
                      />
                    </td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Quantity, line ${i + 1}`} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Unit cost, line ${i + 1}`} placeholder={l.product?.cost_price ?? ''} value={l.unit_cost} onChange={(e) => setLine(l.key, { unit_cost: e.target.value })} /></td>
                    <td className="py-3 text-right font-medium">{money(Number(l.quantity) * cost)}</td>
                    <td className="py-1 text-right">
                      <Button variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()]))}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Button variant="secondary" size="sm" className="mt-3" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((ls) => [...ls, newLine()])}>Add line</Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardBody>
            <label htmlFor="po-notes" className="mb-1 block text-sm font-medium text-gray-700">Notes for the supplier</label>
            <textarea id="po-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-3 text-sm">
            <div className="flex justify-between text-base font-semibold"><span>Order total</span><span>{money(total)}</span></div>
            <p className="text-gray-500">The order goes to an approver. Stock changes only when you receive the goods.</p>
            <div className="flex justify-end pt-2">
              <Button loading={save.isPending} onClick={submit}>{id ? 'Save changes' : 'Send for approval'}</Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
