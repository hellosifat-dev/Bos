import { useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { reportsApi, type LoadedReport, type ReportAccount, type ReportKey } from '@/api/reports'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { Tabs } from '@/components/ui/Tabs'
import { usePermission } from '@/hooks/usePermission'
import { downloadCsv } from '@/utils/csv'
import { money } from '@/utils/format'

const allTabs: ReadonlyArray<readonly [ReportKey, string]> = [
  ['profit-loss', 'Profit & loss'], ['balance-sheet', 'Balance sheet'], ['trial-balance', 'Trial balance'],
  ['sales', 'Sales'], ['inventory', 'Inventory valuation'], ['expenses', 'Expenses'],
]
/** These read the ledger and need accounting.view on the API. */
const accountingTabs: ReportKey[] = ['profit-loss', 'balance-sheet', 'trial-balance']
const ranged: ReportKey[] = ['profit-loss', 'sales', 'expenses']
const pointInTime: ReportKey[] = ['balance-sheet', 'trial-balance']

/** Flat rows for CSV export. */
function csvRows(report: LoadedReport): Array<Record<string, unknown>> {
  switch (report.key) {
    case 'profit-loss':
      return [...report.data.income, ...report.data.expenses].map((a) => ({ code: a.code, account: a.name, type: a.type, amount: a.balance }))
    case 'balance-sheet':
      return [...report.data.assets, ...report.data.liabilities, ...report.data.equity].map((a) => ({ code: a.code, account: a.name, type: a.type, balance: a.balance }))
    case 'trial-balance':
      return report.data.accounts.map((a) => ({ code: a.code, account: a.name, debit: a.debit_balance, credit: a.credit_balance }))
    case 'sales': return report.data.daily
    case 'inventory': return report.data.by_category
    case 'expenses': return report.data.by_account
  }
}

const Section = ({ title, rows, total }: { title: string; rows: ReportAccount[]; total: number }) => (
  <div className="space-y-1">
    <h3 className="font-semibold text-gray-900">{title}</h3>
    {rows.length === 0 && <p className="text-sm text-gray-400">None</p>}
    {rows.map((r) => (
      <div key={r.id} className="flex justify-between text-sm"><span>{r.code ? `${r.code} · ` : ''}{r.name}</span><span>{money(r.balance)}</span></div>
    ))}
    <div className="flex justify-between border-t pt-1 text-sm font-semibold"><span>Total {title.toLowerCase()}</span><span>{money(total)}</span></div>
  </div>
)
const Line = ({ label, value, strong }: { label: string; value: number; strong?: boolean }) => (
  <div className={`flex justify-between ${strong ? 'border-t pt-2 text-base font-bold' : 'text-sm'}`}>
    <span>{label}</span><span className={value < 0 ? 'text-red-600' : ''}>{money(value)}</span>
  </div>
)
const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="rounded-lg border border-gray-200 p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></div>
)
const Th = ({ children, right }: { children: ReactNode; right?: boolean }) => (
  <th scope="col" className={`py-2 ${right ? 'text-right' : ''}`}>{children}</th>
)

function ReportBody({ report }: { report: LoadedReport }) {
  switch (report.key) {
    case 'profit-loss': {
      const d = report.data
      return (
        <>
          <Section title="Income" rows={d.income} total={d.total_income} />
          <Line label="Cost of sales" value={-d.cost_of_sales || 0} />
          <Line label="Gross profit" value={d.gross_profit} strong />
          <Section title="Expenses" rows={d.expenses.filter((e) => e.system_key !== 'cogs')} total={d.operating_expenses} />
          <Line label="Net profit" value={d.net_profit} strong />
        </>
      )
    }
    case 'balance-sheet': {
      const d = report.data
      return (
        <>
          {!d.balanced && <p className="rounded bg-red-50 p-3 text-sm text-red-700">The balance sheet does not balance — check manual journal entries.</p>}
          <Section title="Assets" rows={d.assets} total={d.total_assets} />
          <Section title="Liabilities" rows={d.liabilities} total={d.total_liabilities} />
          <Section title="Equity" rows={[...d.equity, { id: -1, code: '', name: 'Current earnings', balance: d.current_earnings }]} total={d.total_equity} />
          <Line label="Liabilities + equity" value={d.total_liabilities + d.total_equity} strong />
        </>
      )
    }
    case 'trial-balance': {
      const d = report.data
      return (
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs uppercase text-gray-500"><tr><Th>Account</Th><Th right>Debit</Th><Th right>Credit</Th></tr></thead>
          <tbody className="divide-y">
            {d.accounts.map((a) => (
              <tr key={a.id}><td className="py-1.5">{a.code} · {a.name}</td>
                <td className="py-1.5 text-right">{a.debit_balance ? money(a.debit_balance) : ''}</td>
                <td className="py-1.5 text-right">{a.credit_balance ? money(a.credit_balance) : ''}</td></tr>
            ))}
            <tr className="font-semibold"><td className="py-2">Total</td><td className="py-2 text-right">{money(d.total_debit)}</td><td className="py-2 text-right">{money(d.total_credit)}</td></tr>
          </tbody>
        </table>
      )
    }
    case 'sales': {
      const d = report.data
      return (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Orders" value={d.totals.orders} />
            <Stat label="Net sales" value={money(d.totals.net)} />
            <Stat label="Returns" value={money(d.totals.returns)} />
            <Stat label="Average order" value={money(d.totals.average_order)} />
          </div>
          <div>
            <h3 className="mb-2 font-semibold">By day</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs uppercase text-gray-500"><tr><Th>Date</Th><Th right>Orders</Th><Th right>Tax</Th><Th right>Returns</Th><Th right>Net</Th></tr></thead>
                <tbody className="divide-y">{d.daily.map((r) => (
                  <tr key={r.date}><td className="py-1.5">{r.date}</td><td className="py-1.5 text-right">{r.orders}</td><td className="py-1.5 text-right">{money(r.tax)}</td><td className="py-1.5 text-right">{money(r.returns)}</td><td className="py-1.5 text-right">{money(r.net)}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {d.daily.length === 0 && <p className="py-4 text-sm text-gray-400">No sales in this period.</p>}
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 font-semibold">Top products</h3>
              {d.top_products.map((p) => (
                <div key={p.product_id} className="flex justify-between text-sm"><span>{p.name} × {p.quantity}</span><span>{money(p.revenue)}</span></div>
              ))}
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Collections by method</h3>
              {d.payments.map((p) => (
                <div key={p.method} className="flex justify-between text-sm capitalize"><span>{p.method}</span><span>{money(p.amount)}</span></div>
              ))}
            </div>
          </div>
        </>
      )
    }
    case 'inventory': {
      const d = report.data
      return (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Cost value" value={money(d.total_cost_value)} />
            <Stat label="Retail value" value={money(d.total_retail_value)} />
            <Stat label="Low stock items" value={d.low_stock} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase text-gray-500"><tr><Th>Category</Th><Th right>Products</Th><Th right>Units</Th><Th right>Cost value</Th><Th right>Retail value</Th></tr></thead>
              <tbody className="divide-y">{d.by_category.map((c) => (
                <tr key={c.category}><td className="py-1.5">{c.category}</td><td className="py-1.5 text-right">{c.products}</td><td className="py-1.5 text-right">{c.quantity}</td><td className="py-1.5 text-right">{money(c.cost_value)}</td><td className="py-1.5 text-right">{money(c.retail_value)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )
    }
    case 'expenses': {
      const d = report.data
      return (
        <>
          {d.by_account.map((e) => (
            <div key={e.code} className="flex justify-between text-sm"><span>{e.code} · {e.account} ({e.count})</span><span>{money(e.amount)}</span></div>
          ))}
          {d.by_account.length === 0 && <p className="text-sm text-gray-400">No approved expenses in this period.</p>}
          <Line label="Total expenses" value={d.total} strong />
        </>
      )
    }
  }
}

export function ReportsPage() {
  const { can } = usePermission()
  const tabs = can('accounting.view') ? allTabs : allTabs.filter(([k]) => !accountingTabs.includes(k))
  const today = new Date().toLocaleDateString('en-CA')
  const [selected, setTab] = useState<ReportKey>(tabs[0][0])
  // If permissions change (e.g. business switch) fall back to an allowed tab.
  const tab = tabs.some(([k]) => k === selected) ? selected : tabs[0][0]
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const [asOf, setAsOf] = useState(today)

  const params: Record<string, string> = ranged.includes(tab) ? { from, to } : pointInTime.includes(tab) ? { as_of: asOf } : {}
  const { data: report, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['report', tab, params],
    queryFn: () => reportsApi.get(tab, params),
    placeholderData: keepPreviousData,
  })
  // While another tab loads, the placeholder holds the previous tab's report: don't render it as this one.
  const current = report && report.key === tab ? report : undefined

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Reports</h1>
        <div className="flex flex-wrap items-end gap-2">
          {isFetching && current && <Spinner size="sm" className="mb-2" />}
          {ranged.includes(tab) && (
            <>
              <div className="w-40"><Input label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="w-40"><Input label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
            </>
          )}
          {pointInTime.includes(tab) && <div className="w-40"><Input label="As of" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></div>}
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} disabled={!current}
                  onClick={() => current && downloadCsv(`${tab}-${today}`, csvRows(current))}>Export CSV</Button>
        </div>
      </div>

      <Tabs label="Reports" idPrefix="reports" tabs={tabs} value={tab} onChange={setTab} />

      <div id="reports-panel" role="tabpanel" aria-labelledby={`reports-tab-${tab}`}>
        <Card>
          {current ? (
            <div className="mx-auto max-w-3xl space-y-6"><ReportBody report={current} /></div>
          ) : error && !isFetching ? (
            <ErrorState error={error} title="Could not load this report." onRetry={() => refetch()} compact />
          ) : isLoading || isFetching ? (
            <div className="flex justify-center py-12"><Spinner /></div>
          ) : (
            <ErrorState title="Could not load this report." onRetry={() => refetch()} compact />
          )}
        </Card>
      </div>
    </div>
  )
}
