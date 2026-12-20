import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { crmApi, leadSources } from '@/api/crm'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { money } from '@/utils/format'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

export function CrmReportPage() {
  const [from, setFrom] = useState(daysAgo(90))
  const [to, setTo] = useState(daysAgo(0))
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['report', 'crm', from, to], queryFn: () => crmApi.report({ from, to }) })

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} retrying={isFetching} />
  const maxStage = Math.max(1, ...data.pipeline.map((s) => Number(s.value ?? 0)))
  const sources = Object.entries(data.leads.by_source).sort((a, b) => b[1] - a[1])
  const maxSource = Math.max(1, ...sources.map(([, n]) => n))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sales pipeline report</h1>
          <p className="text-sm text-gray-500">Where deals stand, how many you win and where your leads come from.</p>
        </div>
        <div className="flex gap-2">
          <Input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Deals won" value={`${data.won.count} · ${money(data.won.value)}`} />
        <Stat label="Deals lost" value={`${data.lost.count} · ${money(data.lost.value)}`} />
        <Stat label="Win rate" value={data.win_rate === null ? '—' : `${Math.round(data.win_rate)}%`} />
        <Stat label="Leads turned customer" value={`${data.leads.converted} of ${data.leads.total}`} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold text-gray-900">Open deals by stage</h2>
          <ul className="mt-4 space-y-3">
            {data.pipeline.map((s) => (
              <li key={s.id}>
                <div className="flex justify-between text-sm"><span>{s.name} <span className="text-gray-400">{s.deals_count}</span></span><span className="font-medium">{money(s.value ?? 0)}</span></div>
                <div className="mt-1 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${(Number(s.value ?? 0) / maxStage) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="font-semibold text-gray-900">Where leads came from</h2>
          {sources.length === 0 ? <p className="mt-4 text-sm text-gray-500">No leads in this period.</p> : (
            <ul className="mt-4 space-y-3">
              {sources.map(([k, n]) => (
                <li key={k}>
                  <div className="flex justify-between text-sm"><span>{leadSources.find((s) => s.value === k)?.label ?? (k || 'Not set')}</span><span className="font-medium">{n}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-gray-700" style={{ width: `${(n / maxSource) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="font-semibold text-gray-900">Why deals were lost</h2>
          {Object.keys(data.lost_reasons).length === 0 ? <p className="mt-4 text-sm text-gray-500">No lost deals in this period.</p> : (
            <ul className="mt-3 divide-y text-sm">{Object.entries(data.lost_reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => <li key={r} className="flex justify-between py-2"><span>{r || 'No reason given'}</span><span>{n}</span></li>)}</ul>
          )}
        </Card>
        <Card>
          <h2 className="font-semibold text-gray-900">Quotations</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-gray-500">Sent</dt><dd>{data.quotations.sent}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-500">Turned into orders</dt><dd>{data.quotations.converted}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-500">Value of those orders</dt><dd className="font-medium">{money(data.quotations.value_converted)}</dd></div>
          </dl>
        </Card>
      </div>
    </div>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold text-gray-900">{value}</p></div>
)
