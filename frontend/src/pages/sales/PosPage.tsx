import { useMemo, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Minus, Plus, Printer, Search, Trash2 } from 'lucide-react'
import { apiClient } from '@/api/client'
import { ordersApi, paymentMethods, posApi, type Customer, type Order, type PosProduct } from '@/api/sales'
import { listPrice } from '@/api/wholesale'
import { PricesNotice, useCustomerPrices } from '@/components/sales/CustomerPrices'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Alert } from '@/components/ui/Alert'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { getErrorMessage, money } from '@/utils/format'
import { Invoice } from './OrderDetailPage'
import { RewardsFields, noRewards, type Rewards } from '@/components/sales/RewardsFields'

interface CartLine { product: PosProduct; quantity: number; discount: number }
interface Receipt { order: Order | null; number?: string; change: number }

export function PosPage() {
  const qc = useQueryClient()
  const searchRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 250)
  const [category, setCategory] = useState('')
  const [warehouse, setWarehouse] = useState('')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [discount, setDiscount] = useState('')
  const [rewards, setRewards] = useState<Rewards>(noRewards)
  const [method, setMethod] = useState('cash')
  const [tendered, setTendered] = useState('')
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [loadingReceipt, setLoadingReceipt] = useState(false)

  // Categories and warehouses are short lists; customers use a searchable combobox instead.
  const list = <T,>(endpoint: string) => apiClient.get(endpoint, { params: { all: 1 } }).then((r) => r.data.data as T[])
  const { data: categories = [] } = useQuery({ queryKey: ['options', '/categories'], queryFn: () => list<{ id: number; name: string }>('/categories') })
  const { data: warehouses = [] } = useQuery({ queryKey: ['options', '/warehouses'], queryFn: () => list<{ id: number; name: string }>('/warehouses') })

  const { data: products = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['pos-products', term, category, warehouse],
    queryFn: () => posApi.products({ search: term || undefined, category_id: category || undefined, warehouse_id: warehouse || undefined }),
    placeholderData: keepPreviousData,
  })

  const add = (p: PosProduct) => {
    setCart((c) => {
      const existing = c.find((l) => l.product.id === p.id)
      const qty = (existing?.quantity ?? 0) + 1
      if (p.track_stock && qty > p.available) { toast.error(`Only ${p.available} ${p.name} in stock.`); return c }
      return existing ? c.map((l) => (l.product.id === p.id ? { ...l, quantity: qty } : l)) : [...c, { product: p, quantity: 1, discount: 0 }]
    })
  }
  const setQty = (id: number, qty: number) =>
    setCart((c) => c.flatMap((l) => {
      if (l.product.id !== id) return [l]
      if (qty <= 0) return []
      if (l.product.track_stock && qty > l.product.available) { toast.error('Not enough stock.'); return [l] }
      return [{ ...l, quantity: qty }]
    }))

  // A customer in a price-list group pays the list price; the till shows it before charging.
  const customerPrices = useCustomerPrices(customer)
  const activePrices = customerPrices.prices
  const unitOf = (l: CartLine) => listPrice(activePrices, l.product.id, Number(l.product.sell_price), l.quantity)

  const totals = useMemo(() => {
    let sub = 0, tax = 0, disc = 0
    for (const l of cart) {
      const gross = l.quantity * listPrice(activePrices, l.product.id, Number(l.product.sell_price), l.quantity).price
      const d = Math.min(l.discount, gross)
      sub += gross; disc += d
      tax += Math.round((gross - d) * Number(l.product.tax_rate)) / 100
    }
    const orderDisc = Math.min(Number(discount) || 0, sub - disc + tax)
    const net = Math.max(sub - disc - orderDisc, 0)
    const extra = Math.min(rewards.couponDiscount + rewards.pointsValue, Math.max(sub - disc + tax - orderDisc, 0))
    return { sub, tax, net, disc: disc + orderDisc + extra, total: Math.round((sub - disc + tax - orderDisc - extra) * 100) / 100 }
  }, [cart, discount, rewards, activePrices])

  const paid = method === 'cash' ? Math.min(Number(tendered) || totals.total, totals.total) : totals.total
  const change = method === 'cash' && Number(tendered) > totals.total ? Number(tendered) - totals.total : 0

  const resetSale = () => { setCart([]); setDiscount(''); setTendered(''); setCustomer(null); setRewards(noRewards) }

  const checkout = useMutation({
    mutationFn: () => posApi.checkout({
      customer_id: customer ? Number(customer.id) : null,
      warehouse_id: warehouse ? Number(warehouse) : null,
      discount: Number(discount) || 0,
      coupon_code: rewards.couponCode || undefined,
      loyalty_points: rewards.points || undefined,
      items: cart.map((l) => ({ product_id: l.product.id, quantity: l.quantity, discount: l.discount, unit_price: activePrices ? unitOf(l).price : undefined })),
      payments: paid > 0 ? [{ amount: Math.round(paid * 100) / 100, method }] : [],
      tendered: Number(tendered) || undefined,
    }),
    onSuccess: async (res) => {
      // The sale is saved: clear the cart straight away so it can never be charged twice.
      resetSale()
      qc.invalidateQueries({ queryKey: ['pos-products'] })
      qc.invalidateQueries({ queryKey: ['orders'] })
      setReceipt({ order: null, number: res.data?.number, change: res.change })
      setLoadingReceipt(true)
      try {
        const order = await ordersApi.get(res.data.id)
        setReceipt({ order, number: order.number, change: res.change })
      } catch {
        // Fetching the receipt failed, not the sale.
        toast.error('Sale saved, receipt unavailable.')
      } finally {
        setLoadingReceipt(false)
      }
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Checkout failed.')),
    onSettled: () => { submitting.current = false },
  })

  const charge = () => {
    if (submitting.current || checkout.isPending || !cart.length || !customerPrices.ready) return
    submitting.current = true
    checkout.mutate()
  }

  const onSearchKey = (e: React.KeyboardEvent) => {
    // Barcode scanners type the code then press Enter: add an exact match straight to the cart.
    if (e.key !== 'Enter') return
    const hit = products.find((p) => p.barcode === search || p.sku.toLowerCase() === search.toLowerCase()) ?? (products.length === 1 ? products[0] : undefined)
    if (hit) { add(hit); setSearch('') }
  }

  const closeReceipt = () => { setReceipt(null); searchRef.current?.focus() }

  return (
    // Phones/tablets: products then cart, stacked. Desktop: side-by-side, filling the viewport.
    <div className="flex flex-col gap-4 lg:grid lg:h-[calc(100vh-8rem)] lg:grid-cols-[1fr_380px]">
      <div className="flex min-h-0 flex-col rounded-xl border border-gray-200 bg-white">
        <div className="grid grid-cols-1 gap-2 border-b p-3 sm:grid-cols-3">
          <Input ref={searchRef} autoFocus leftIcon={<Search className="h-4 w-4" />} placeholder="Search or scan barcode…"
                 aria-label="Search products or scan barcode"
                 value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onSearchKey} />
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="All categories"
                  options={categories.map((c) => ({ value: String(c.id), label: c.name }))} />
          <Select aria-label="Warehouse" value={warehouse} onChange={(e) => { setWarehouse(e.target.value); setCart([]) }} placeholder="Default warehouse"
                  options={warehouses.map((w) => ({ value: String(w.id), label: w.name }))} />
        </div>
        <div className="max-h-[60vh] min-h-0 flex-1 overflow-y-auto p-3 lg:max-h-none">
          {isLoading ? <div className="flex justify-center py-12"><Spinner /></div> : error && !products.length ? (
            <ErrorState error={error} title="Could not load products." onRetry={() => refetch()} retrying={isFetching} compact />
          ) : products.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400">No products found.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {products.map((p) => {
                const out = p.track_stock && p.available <= 0
                return (
                  <button type="button" key={p.id} disabled={out} onClick={() => add(p)}
                          className="flex flex-col rounded-lg border border-gray-200 p-3 text-left transition hover:border-primary-400 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50">
                    <span className="line-clamp-2 text-sm font-medium text-gray-900">{p.name}</span>
                    <span className="text-xs text-gray-400">{p.sku}</span>
                    <span className="mt-auto pt-2 text-sm font-semibold text-primary-700">{money(p.sell_price)}</span>
                    <span className={`text-xs ${out ? 'text-red-500' : 'text-gray-500'}`}>
                      {p.track_stock ? (out ? 'Out of stock' : `${p.available} in stock`) : 'Service'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-col rounded-xl border border-gray-200 bg-white">
        <div className="border-b p-3">
          <AsyncCombobox<Customer>
            endpoint="/customers"
            ariaLabel="Customer"
            nullLabel="Walk-in customer"
            placeholder="Search customers…"
            value={customer}
            onChange={setCustomer}
            getLabel={(c) => c.name}
            getDescription={(c) => c.phone || c.email}
          />
        </div>
        <div className="min-h-0 flex-1 divide-y overflow-y-auto" aria-label="Cart" role="region">
          {cart.length === 0 ? <p className="py-12 text-center text-sm text-gray-400">Cart is empty.</p> : cart.map((l) => (
            <div key={l.product.id} className="flex items-center gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{l.product.name}</p>
                <p className="text-xs text-gray-500">{money(unitOf(l).price)} each{unitOf(l).special && <span className="ml-1.5 rounded bg-green-50 px-1 font-medium text-green-700">{activePrices?.name}</span>}</p>
              </div>
              <Button variant="ghost" size="sm" aria-label={`Decrease ${l.product.name}`} onClick={() => setQty(l.product.id, l.quantity - 1)}><Minus className="h-3 w-3" /></Button>
              <span className="w-8 text-center text-sm" aria-label={`Quantity ${l.quantity}`}>{l.quantity}</span>
              <Button variant="ghost" size="sm" aria-label={`Increase ${l.product.name}`} onClick={() => setQty(l.product.id, l.quantity + 1)}><Plus className="h-3 w-3" /></Button>
              <span className="w-20 text-right text-sm font-medium">{money(l.quantity * unitOf(l).price)}</span>
              <Button variant="ghost" size="sm" aria-label={`Remove ${l.product.name}`} onClick={() => setQty(l.product.id, 0)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
            </div>
          ))}
        </div>
        <div className="space-y-2 border-t p-3 text-sm">
          <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>{money(totals.sub)}</span></div>
          <div className="flex justify-between"><span className="text-gray-500">Tax</span><span>{money(totals.tax)}</span></div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-gray-500">Discount</span>
            <div className="w-28"><Input type="number" min="0" step="any" aria-label="Order discount" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
          </div>
          <RewardsFields compact amount={totals.net} hasCustomer={!!customer} customerPoints={Number(customer?.loyalty_points ?? 0)} value={rewards} onChange={setRewards} />
          <div className="flex justify-between border-t pt-2 text-lg font-bold"><span>Total</span><span>{money(totals.total)}</span></div>
          <div className="grid grid-cols-2 gap-2">
            <Select aria-label="Payment method" value={method} onChange={(e) => setMethod(e.target.value)} options={paymentMethods} />
            {method === 'cash' && <Input type="number" min="0" step="any" placeholder="Cash received" aria-label="Cash received" value={tendered} onChange={(e) => setTendered(e.target.value)} />}
          </div>
          {change > 0 && <p className="text-right text-green-700">Change: {money(change)}</p>}
          {method === 'cash' && Number(tendered) > 0 && Number(tendered) < totals.total && (
            <p className="text-right text-amber-600">Partial payment — {money(totals.total - Number(tendered))} will be due.</p>
          )}
          <PricesNotice failed={customerPrices.failed} onRetry={customerPrices.retry} />
          <Button className="w-full" size="lg" disabled={!cart.length || checkout.isPending || !customerPrices.ready} loading={checkout.isPending || customerPrices.loading} onClick={charge}>
            Charge {money(totals.total)}
          </Button>
        </div>
      </div>

      <Modal open={!!receipt} onClose={closeReceipt} title="Sale complete" size="lg"
             footer={<div className="flex justify-end gap-2 print:hidden">
               {receipt?.order && <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print receipt</Button>}
               <Button onClick={closeReceipt}>New sale</Button>
             </div>}>
        {receipt && (
          <div className="space-y-4">
            {receipt.change > 0 && <p className="rounded-lg bg-green-50 p-3 text-center text-lg font-semibold text-green-700">Change due: {money(receipt.change)}</p>}
            {receipt.order ? <Invoice order={receipt.order} /> : loadingReceipt ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : (
              <Alert variant="warning">
                Sale saved{receipt.number ? ` as ${receipt.number}` : ''}, receipt unavailable. You can print it later from Orders.
              </Alert>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
