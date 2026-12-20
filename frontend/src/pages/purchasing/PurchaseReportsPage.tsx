import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { purchasingApi } from '@/api/purchasing'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { money } from '@/utils/format'
import { qty } from './purchasingUi'

const buckets = [['current', 'Not yet due'], ['d1_30', '1–30 days late'], ['d31_60', '31–60'], ['d61_90', '61–90'], ['d90_plus', 'Over 90']] as const

export function PurchaseReportsPage() {
  const first = new Date(); first.setDate(1)
  const [from, setFrom] = useState(first.toISOString().slice(0, 10))
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10))
  const payables = useQuery({ queryKey: ['report', 'payables'], queryFn: purchasingApi.payables })
  const purchases = useQuery({ queryKey: ['report', 'purchases', from, to], placeholderData: keepPreviousData, queryFn: () => purchasingApi.purchases({ from, to }) })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Purchase reports</h1>
        <p className="text-sm text-gray-500">What you owe suppliers and what you bought.</p>
      </div>

      <Card padding="none">
        <div className="flex items-baseline justify-between px-6 pt-5">
          <h2 className="font-semibold text-gray-900">What you owe, by how late it is</h2>
          {payables.data && <p className="text-sm text-gray-500">Total <span className="font-semibold text-gray-900">{money(payables.data.totals.total)}</span></p>}
        </div>
        {payables.isLoading ? <div className="p-8"><Spinner /></div> : payables.error ? <ErrorState error={payables.error} onRetry={() => payables.refetch()} /> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-y bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="px-6 py-2">Supplier</th>{buckets.map(([k, l]) => <th key={k} className="px-4 py-2 text-right">{l}</th>)}<th className="px-6 py-2 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y">
                {payables.data!.rows.length === 0 && <tr><td colSpan={7} className="px-6 py-8 text-center text-gray-500">You owe no supplier anything.</td></tr>}
                {payables.data!.rows.map((r) => (
                  <tr key={r.supplier_id}>
                    <td className="px-6 py-2"><Link to={`/app/suppliers/${r.supplier_id}`} className="font-medium text-primary-700 hover:underline">{r.supplier}</Link></td>
                    {buckets.map(([k]) => <td key={k} className={`px-4 py-2 text-right ${k !== 'current' && r[k] > 0 ? 'text-red-600' : ''}`}>{r[k] ? money(r[k]) : '—'}</td>)}
                    <td className="px-6 py-2 text-right font-semibold">{money(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card padding="none">
        <div className="flex flex-wrap items-end justify-between gap-3 px-6 pt-5">
          <h2 className="font-semibold text-gray-900">Purchases</h2>
          <div className="flex gap-2">
            <Input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {purchases.isLoading ? <div className="p-8"><Spinner /></div> : purchases.error ? <ErrorState error={purchases.error} onRetry={() => purchases.refetch()} /> : (
          <div className="space-y-6 p-6">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Goods received" value={money(purchases.data!.total_received)} />
              <Stat label="Returned" value={money(purchases.data!.total_returned)} />
              <Stat label="Orders raised" value={String(purchases.data!.orders.count)} />
              <Stat label="Still open" value={String(purchases.data!.orders.open)} />
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-gray-500"><tr><th className="py-2">Supplier</th><th className="py-2 text-right">Received</th><th className="py-2 text-right">Paid</th></tr></thead>
                <tbody className="divide-y">
                  {purchases.data!.by_supplier.length === 0 && <tr><td colSpan={3} className="py-4 text-gray-500">Nothing received in this period.</td></tr>}
                  {purchases.data!.by_supplier.map((s) => <tr key={s.supplier}><td className="py-2">{s.supplier}</td><td className="py-2 text-right">{money(s.received)}</td><td className="py-2 text-right">{money(s.paid)}</td></tr>)}
                </tbody>
              </table>
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-gray-500"><tr><th className="py-2">Product</th><th className="py-2 text-right">Quantity</th><th className="py-2 text-right">Value</th></tr></thead>
                <tbody className="divide-y">
                  {purchases.data!.by_product.slice(0, 15).map((p) => <tr key={`${p.product}-${p.sku}`}><td className="py-2">{p.product}</td><td className="py-2 text-right">{qty(p.quantity)}</td><td className="py-2 text-right">{money(p.value)}</td></tr>)}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-lg border border-gray-200 p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></div>
)
