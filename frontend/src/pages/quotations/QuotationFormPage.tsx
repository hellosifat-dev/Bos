import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { apiClient } from '@/api/client'
import { crmApi, type QuoteInput } from '@/api/crm'
import type { Customer } from '@/api/sales'
import { listPrice } from '@/api/wholesale'
import { PricesNotice, useCustomerPrices } from '@/components/sales/CustomerPrices'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { getErrorMessage, money } from '@/utils/format'

interface ProductOpt { id: number; name: string; sku?: string; sell_price: string; tax_rate?: string; stock_quantity?: number | string }
interface Line { key: number; product: ProductOpt | null; quantity: string; unit_price: string; discount: string }

let lineKey = 0
const newLine = (): Line => ({ key: ++lineKey, product: null, quantity: '1', unit_price: '', discount: '' })
const today = () => new Date().toISOString().slice(0, 10)
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

export function QuotationFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const submitting = useRef(false)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [quoteDate, setQuoteDate] = useState(today())
  const [validUntil, setValidUntil] = useState(inDays(15))
  const [discount, setDiscount] = useState('')
  const [notes, setNotes] = useState('')
  const [terms, setTerms] = useState('Prices include VAT where shown. Delivery within 7 days of confirmation.')
  const [lines, setLines] = useState<Line[]>(() => [newLine()])
  const dealId = params.get('deal')

  const preset = params.get('customer')
  useQuery({
    queryKey: ['customer', preset], enabled: !!preset && !id,
    queryFn: () => apiClient.get(`/customers/${preset}`).then((r) => { setCustomer(r.data.data as Customer); return r.data.data }),
  })

  const { data: existing, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['quotation', id], queryFn: () => crmApi.quotation(id!), enabled: !!id })
  useEffect(() => {
    if (!existing) return
    setCustomer((existing.customer as Customer) ?? null)
    setQuoteDate(existing.quote_date.slice(0, 10))
    setValidUntil(existing.valid_until?.slice(0, 10) ?? '')
    setDiscount(Number(existing.discount) ? String(Number(existing.discount)) : '')
    setNotes(existing.notes ?? ''); setTerms(existing.terms ?? '')
    setLines((existing.items ?? []).map((i) => ({
      key: ++lineKey, product: { id: i.product_id, name: i.name, sku: i.sku, sell_price: i.unit_price, tax_rate: i.tax_rate },
      quantity: String(Number(i.quantity)), unit_price: i.unit_price, discount: Number(i.discount) ? String(Number(i.discount)) : '',
    })))
  }, [existing])

  // A close estimate; the server works out the exact figures the same way the order will.
  // Lines left blank get the customer's price list on the server; show the same price here.
  const customerPrices = useCustomerPrices(customer)
  const activePrices = customerPrices.prices

  const totals = useMemo(() => {
    let net = 0, tax = 0
    for (const l of lines) {
      if (!l.product) continue
      const price = l.unit_price === '' ? listPrice(activePrices, Number(l.product.id), Number(l.product.sell_price), Number(l.quantity) || 0).price : Number(l.unit_price)
      const lineNet = Math.max(Number(l.quantity) * price - (Number(l.discount) || 0), 0)
      net += lineNet
      tax += lineNet * Number(l.product.tax_rate ?? 0) / 100
    }
    const d = Math.min(Number(discount) || 0, net)
    const taxAfter = net > 0 ? tax * (net - d) / net : 0
    return { net, discount: d, tax: taxAfter, total: net - d + taxAfter }
  }, [lines, discount, activePrices])

  const save = useMutation({
    mutationFn: () => {
      const payload: QuoteInput = {
        customer_id: Number(customer!.id), quote_date: quoteDate, valid_until: validUntil || undefined,
        discount: Number(discount) || 0, notes: notes || undefined, terms: terms || undefined,
        ...(dealId && !id ? { deal_id: Number(dealId) } : {}),
        items: lines.filter((l) => l.product).map((l) => ({
          product_id: Number(l.product!.id), quantity: Number(l.quantity),
          unit_price: l.unit_price === '' ? undefined : Number(l.unit_price), discount: Number(l.discount) || 0,
        })),
      }
      return id ? crmApi.updateQuote(Number(id), payload).then((r) => r.data) : crmApi.createQuote(payload).then((r) => r.data)
    },
    onSuccess: (q) => {
      toast.success(id ? 'Quotation updated.' : `Quotation ${q.number} saved.`)
      qc.invalidateQueries({ queryKey: ['quotations'] }); qc.invalidateQueries({ queryKey: ['quotation', String(q.id)] })
      navigate(`/app/quotations/${q.id}`)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not save the quotation.')),
    onSettled: () => { submitting.current = false },
  })
  const submit = () => {
    if (submitting.current || save.isPending) return
    if (!customer) { toast.error('Choose a customer.'); return }
    if (!lines.some((l) => l.product)) { toast.error('Add at least one product.'); return }
    submitting.current = true
    save.mutate()
  }
  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  if (id && isLoading) return <PageSpinner />
  if (id && error) return <ErrorState error={error} title="Could not load this quotation." onRetry={() => refetch()} retrying={isFetching} />
  if (existing && !['draft', 'sent'].includes(existing.status)) return <p className="text-sm text-gray-600">Only draft or sent quotations can be edited.</p>

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <button type="button" onClick={() => navigate('/app/quotations')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to quotations
      </button>
      <h1 className="text-2xl font-bold text-gray-900">{id ? `Edit ${existing?.number ?? ''}` : 'New quotation'}</h1>

      <Card>
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <AsyncCombobox<Customer> label="Customer *" endpoint="/customers" placeholder="Search customers…" params={{ status: 'active' }}
                                     value={customer} onChange={setCustomer} getLabel={(c) => c.name} getDescription={(c) => c.phone || c.email} />
          </div>
          <Input label="Quote date" type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
          <Input label="Valid until" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          <Input label="Discount on the whole quote" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </CardBody>
      </Card>

      <Card padding="none">
        <div className="px-6 pt-5"><CardHeader title="Items" subtitle="Prices start at the selling price; change them for this customer if you agreed another price." /></div>
        <div className="overflow-x-auto p-6 pt-3">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr><th className="pb-2">Product</th><th className="w-24 pb-2">Quantity</th><th className="w-32 pb-2">Unit price</th><th className="w-28 pb-2">Discount</th>
                <th className="w-32 pb-2 text-right">Line total</th><th className="w-10"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="align-top">
              {lines.map((l, i) => {
                const base = l.product ? listPrice(activePrices, Number(l.product.id), Number(l.product.sell_price), Number(l.quantity) || 0).price : 0
                const price = l.unit_price === '' ? base : Number(l.unit_price)
                return (
                  <tr key={l.key}>
                    <td className="py-1 pr-2">
                      <AsyncCombobox<ProductOpt> endpoint="/products" ariaLabel={`Product, line ${i + 1}`} placeholder="Search products…" params={{ status: 'active' }}
                        value={l.product} onChange={(p) => setLine(l.key, { product: p, unit_price: '' })}
                        getLabel={(p) => (p.sku ? `${p.name} (${p.sku})` : p.name)} getDescription={(p) => `Price ${money(p.sell_price)}`} />
                    </td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Quantity, line ${i + 1}`} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Unit price, line ${i + 1}`} placeholder={l.product ? String(base) : ''} value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Discount, line ${i + 1}`} value={l.discount} onChange={(e) => setLine(l.key, { discount: e.target.value })} /></td>
                    <td className="py-3 pr-2 text-right">{l.product ? money(Math.max(Number(l.quantity) * price - (Number(l.discount) || 0), 0)) : '—'}</td>
                    <td className="py-1"><Button variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4 text-red-500" /></Button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Button variant="ghost" size="sm" icon={<Plus className="h-4 w-4" />} className="mt-2" onClick={() => setLines((ls) => [...ls, newLine()])}>Add a line</Button>
          <div className="ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-gray-500">Items</span><span>{money(totals.net)}</span></div>
            {totals.discount > 0 && <div className="flex justify-between"><span className="text-gray-500">Discount</span><span>-{money(totals.discount)}</span></div>}
            <div className="flex justify-between"><span className="text-gray-500">VAT</span><span>{money(totals.tax)}</span></div>
            <div className="flex justify-between border-t pt-1 text-base font-semibold"><span>Total, about</span><span>{money(totals.total)}</span></div>
          </div>
        </div>
      </Card>

      <Card>
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Note to the customer" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Input label="Terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </CardBody>
      </Card>

      <PricesNotice failed={customerPrices.failed} onRetry={customerPrices.retry} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
        <Button disabled={!customerPrices.ready} loading={save.isPending || customerPrices.loading} onClick={submit}>{id ? 'Save changes' : 'Save quotation'}</Button>
      </div>
    </div>
  )
}
