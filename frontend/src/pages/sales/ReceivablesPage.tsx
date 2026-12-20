import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { crmApi } from '@/api/crm'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { money } from '@/utils/format'

const buckets = [['current', 'Not yet due'], ['d1_30', '1–30 days late'], ['d31_60', '31–60'], ['d61_90', '61–90'], ['d90_plus', 'Over 90']] as const

export function ReceivablesPage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['report', 'receivables'], queryFn: crmApi.receivables })
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Money owed to you</h1>
        <p className="text-sm text-gray-500">Unpaid invoices by customer and how late they are. Late money first.</p>
      </div>
      {data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {buckets.map(([k, l]) => (
            <div key={k} className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs text-gray-500">{l}</p>
              <p className={`mt-1 text-lg font-semibold ${k !== 'current' && data.totals[k] > 0 ? 'text-red-600' : ''}`}>{money(data.totals[k])}</p>
            </div>
          ))}
          <div className="rounded-xl border border-gray-900 bg-gray-900 p-4 text-white"><p className="text-xs text-gray-300">Total owed</p><p className="mt-1 text-lg font-semibold">{money(data.totals.total)}</p></div>
        </div>
      )}
      <Card padding="none">
        {isLoading ? <div className="p-8"><Spinner /></div> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="px-5 py-2">Customer</th>{buckets.map(([k, l]) => <th key={k} className="px-3 py-2 text-right">{l}</th>)}<th className="px-5 py-2 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y">
                {data!.rows.length === 0 && <tr><td colSpan={7} className="px-5 py-10 text-center text-gray-500">Nobody owes you anything.</td></tr>}
                {data!.rows.map((r) => (
                  <tr key={r.customer_id ?? 0}>
                    <td className="px-5 py-2">
                      {r.customer_id ? <Link className="font-medium text-primary-700 hover:underline" to={`/app/customers/${r.customer_id}`}>{r.customer}</Link> : <span className="font-medium">{r.customer}</span>}
                      <span className="block text-xs text-gray-500">{r.invoices} unpaid{r.phone ? ` · ${r.phone}` : ''}</span>
                    </td>
                    {buckets.map(([k]) => <td key={k} className={`px-3 py-2 text-right ${k !== 'current' && r[k] > 0 ? 'text-red-600' : ''}`}>{r[k] ? money(r[k]) : '—'}</td>)}
                    <td className="px-5 py-2 text-right font-semibold">{money(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
