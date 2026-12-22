import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { apiClient } from '@/api/client'
import { ordersApi, type Customer, type Order, type OrderInput } from '@/api/sales'
import { listPrice } from '@/api/wholesale'
import { PricesNotice, useCustomerPrices } from '@/components/sales/CustomerPrices'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { getErrorMessage, money } from '@/utils/format'
import { RewardsFields, noRewards, type Rewards } from '@/components/sales/RewardsFields'

interface ProductOpt { id: number; name: string; sku?: string; sell_price: string; tax_rate: string }
interface Line { key: number; product: ProductOpt | null; quantity: string; unit_price: string; discount: string }

let lineKey = 0
const newLine = (): Line => ({ key: ++lineKey, product: null, quantity: '1', unit_price: '', discount: '0' })

export function OrderFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const submitting = useRef(false)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [warehouse, setWarehouse] = useState('')
  const [notes, setNotes] = useState('')
  const [discount, setDiscount] = useState('0')
  const [dueDate, setDueDate] = useState('')
  const [rewards, setRewards] = useState<Rewards>(noRewards)
  const [lines, setLines] = useState<Line[]>(() => [newLine()])

  // Warehouses are a short list; products and customers are searched on the server.
  const { data: warehouses = [] } = useQuery({
    queryKey: ['options', '/warehouses'],
    queryFn: () => apiClient.get('/warehouses', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>),
  })

  // Coming from a customer's page: start with that customer.
  const preset = params.get('customer')
  useQuery({
    queryKey: ['customer', preset], enabled: !!preset && !id,
    queryFn: () => apiClient.get(`/customers/${preset}`).then((r) => { setCustomer(r.data.data as Customer); return r.data.data }),
  })

  const { data: existing, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['order', id], queryFn: () => ordersApi.get(id!), enabled: !!id })
  useEffect(() => {
    if (!existing) return
    setCustomer(existing.customer ?? null)
    setWarehouse(existing.warehouse_id ? String(existing.warehouse_id) : '')
    setNotes(existing.notes ?? '')
    setDueDate((existing as Order & { due_date?: string | null }).due_date?.slice(0, 10) ?? '')
    const lineDisc = (existing.items ?? []).reduce((s, i) => s + Number(i.discount), 0)
    setDiscount(String(Math.max(Number(existing.discount_total) - lineDisc, 0)))
    const items = existing.items ?? []
    setLines(items.length ? items.map((i) => ({
      key: ++lineKey,
      product: { id: i.product_id, name: i.name, sku: i.sku, sell_price: i.unit_price, tax_rate: i.tax_rate },
      quantity: String(Number(i.quantity)), unit_price: i.unit_price, discount: i.discount,
    })) : [newLine()])
  }, [existing])

  // Lines left blank get the customer's price list on the server; show the same price here.
  const customerPrices = useCustomerPrices(customer)
  const activePrices = customerPrices.prices
  const basePrice = (p: { id: number | string; sell_price: string | number }, q: string) => listPrice(activePrices, Number(p.id), Number(p.sell_price), Number(q) || 0)

  const totals = useMemo(() => {
    let sub = 0, tax = 0, disc = 0
    for (const l of lines) {
      const p = l.product
      if (!p) continue
      const price = l.unit_price === '' ? listPrice(activePrices, Number(p.id), Number(p.sell_price), Number(l.quantity) || 0).price : Number(l.unit_price)
      const gross = Number(l.quantity) * price
      const d = Math.min(Number(l.discount) || 0, gross)
      sub += gross; disc += d
      tax += Math.round((gross - d) * Number(p.tax_rate)) / 100
    }
    const orderDisc = Math.min(Number(discount) || 0, sub - disc + tax)
    const net = Math.max(sub - disc - orderDisc, 0)
    const extra = id ? 0 : Math.min(rewards.couponDiscount + rewards.pointsValue, Math.max(sub - disc + tax - orderDisc, 0))
    return { sub, tax, net, disc: disc + orderDisc + extra, total: sub - disc + tax - orderDisc - extra }
  }, [lines, discount, rewards, id, activePrices])

  const save = useMutation({
    mutationFn: async (complete: boolean): Promise<{ order: Order; completeError?: unknown }> => {
      const payload: OrderInput = {
        customer_id: customer ? Number(customer.id) : null,
        warehouse_id: warehouse ? Number(warehouse) : null,
        notes: notes || undefined,
        discount: Number(discount) || 0,
        due_date: dueDate || null,
        items: lines.filter((l) => l.product).map((l) => ({
          product_id: Number(l.product!.id), quantity: Number(l.quantity),
          unit_price: l.unit_price === '' ? undefined : Number(l.unit_price), discount: Number(l.discount) || 0,
        })),
      }
      if (!id) {
        // New order: created and completed atomically in one request.
        return { order: await ordersApi.create({ ...payload, complete, coupon_code: rewards.couponCode || undefined, loyalty_points: rewards.points || undefined }) }
      }
      // Editing a draft: the update endpoint has no `complete` flag, so complete separately.
      const order = await ordersApi.update(Number(id), payload)
      if (!complete) return { order }
      try {
        await ordersApi.complete(order.id)
        return { order }
      } catch (completeError) {
        return { order, completeError }
      }
    },
    onSuccess: ({ order, completeError }) => {
      if (completeError) toast.error(`Draft saved, but it could not be completed: ${getErrorMessage(completeError)}`)
      else toast.success('Order saved.')
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['order', String(order.id)] })
      navigate(`/app/orders/${order.id}`)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not save order.')),
    onSettled: () => { submitting.current = false },
  })

  const submit = (complete: boolean) => {
    if (submitting.current || save.isPending) return
    if (!lines.some((l) => l.product)) { toast.error('Add at least one product.'); return }
    submitting.current = true
    save.mutate(complete)
  }

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  if (id && isLoading) return <PageSpinner />
  if (id && error) return <ErrorState error={error} title="Could not load this order." onRetry={() => refetch()} retrying={isFetching} />
  if (existing && existing.status !== 'draft') {
    return <p className="text-sm text-gray-600">Only draft orders can be edited.</p>
  }

  const busy = save.isPending

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <button type="button" onClick={() => navigate('/app/orders')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to orders
      </button>
      <h1 className="text-2xl font-bold text-gray-900">{id ? `Edit ${existing?.number ?? ''}` : 'New order'}</h1>

      <Card>
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <AsyncCombobox<Customer>
            label="Customer"
            endpoint="/customers"
            nullLabel="Walk-in customer"
            placeholder="Search customers…"
            value={customer}
            onChange={setCustomer}
            getLabel={(c) => c.name}
            getDescription={(c) => c.phone || c.email}
          />
          <Select label="Warehouse" value={warehouse} onChange={(e) => setWarehouse(e.target.value)} placeholder="Default warehouse"
                  options={warehouses.map((w) => ({ value: String(w.id), label: w.name }))} />
        </CardBody>
      </Card>

      <Card padding="none">
        <div className="px-6 pt-5"><CardHeader title="Items" /></div>
        <div className="overflow-x-auto p-6 pt-3">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase text-gray-500">
              <tr><th className="pb-2">Product</th><th className="w-24 pb-2">Qty</th><th className="w-32 pb-2">Unit price</th>
                <th className="w-28 pb-2">Discount</th><th className="w-28 pb-2 text-right">Line total</th><th className="w-10"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="align-top">
              {lines.map((l, i) => {
                const p = l.product
                const price = l.unit_price === '' ? (p ? basePrice(p, l.quantity).price : 0) : Number(l.unit_price)
                const net = Number(l.quantity) * price - (Number(l.discount) || 0)
                const lineTotal = p ? net + Math.round(net * Number(p.tax_rate)) / 100 : 0
                return (
                  <tr key={l.key}>
                    <td className="py-1 pr-2">
                      <AsyncCombobox<ProductOpt>
                        endpoint="/products"
                        ariaLabel={`Product, line ${i + 1}`}
                        placeholder="Search products…"
                        value={p}
                        onChange={(prod) => setLine(l.key, { product: prod, unit_price: '' })}
                        getLabel={(pp) => (pp.sku ? `${pp.name} (${pp.sku})` : pp.name)}
                        getDescription={(pp) => money(pp.sell_price)}
                      />
                    </td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Quantity, line ${i + 1}`} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Unit price, line ${i + 1}`} placeholder={p ? String(basePrice(p, l.quantity).price) : ''} value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Discount, line ${i + 1}`} value={l.discount} onChange={(e) => setLine(l.key, { discount: e.target.value })} /></td>
                    <td className="py-3 text-right font-medium">{money(lineTotal)}</td>
                    <td className="py-1 text-right">
                      <Button variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()])}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Button variant="secondary" size="sm" className="mt-3" icon={<Plus className="h-4 w-4" />}
                  onClick={() => setLines((ls) => [...ls, newLine()])}>Add line</Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardBody className="space-y-4">
            <Input label="Order discount" type="number" min="0" step="any" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            {!id && <RewardsFields amount={totals.net} hasCustomer={!!customer} customerPoints={Number(customer?.loyalty_points ?? 0)} value={rewards} onChange={setRewards} />}
            <Input label="Payment due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
                   hint={customer?.payment_terms_days ? `Leave empty to use ${customer.name}'s ${customer.payment_terms_days}-day terms.` : 'Leave empty if paid on the spot.'} />
            <div>
              <label htmlFor="order-notes" className="mb-1 block text-sm font-medium text-gray-700">Notes</label>
              <textarea id="order-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>{money(totals.sub)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Discount</span><span>-{money(totals.disc)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Tax</span><span>{money(totals.tax)}</span></div>
            <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total</span><span>{money(totals.total)}</span></div>
            <PricesNotice failed={customerPrices.failed} onRetry={customerPrices.retry} />
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="secondary" disabled={busy || !customerPrices.ready} loading={busy && save.variables === false} onClick={() => submit(false)}>Save draft</Button>
              <Button disabled={busy || !customerPrices.ready} loading={busy && save.variables === true} onClick={() => submit(true)}>Save &amp; complete</Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
