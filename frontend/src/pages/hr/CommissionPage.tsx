import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { marketingApi } from '@/api/crm'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { ResourcePage } from '@/components/resource/ResourcePage'
import { money } from '@/utils/format'

interface Rule { id: number; employee_id: number; employee?: { id: number; name: string; employee_code: string }; rate: string; min_sale: string; active: boolean }
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10) }

export function CommissionPage() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10))
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['commission', from, to], queryFn: () => marketingApi.commission({ from, to }) })

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Sales commission</h1>
            <p className="text-sm text-gray-500">Staff earn a share of the sales they ring up. Returns take it back. Unpaid commission goes into the next payroll.</p>
          </div>
          <div className="flex gap-2">
            <Input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {data && (
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Sales by staff with commission" value={money(data.totals.sales)} />
            <Stat label="Commission earned" value={money(data.totals.earned)} />
            <Stat label="Waiting for payroll" value={money(data.totals.pending)} />
          </div>
        )}
        <Card padding="none">
          {isLoading ? <div className="p-8"><Spinner /></div> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="border-b bg-gray-50 text-left text-xs text-gray-500">
                  <tr><th className="px-5 py-2">Staff</th><th className="px-5 py-2 text-right">Sales</th><th className="px-5 py-2 text-right">Earned</th><th className="px-5 py-2 text-right">Not paid yet</th><th className="px-5 py-2 text-right">Paid in payroll</th></tr>
                </thead>
                <tbody className="divide-y">
                  {data!.rows.length === 0 && <tr><td colSpan={5} className="px-5 py-8 text-center text-gray-500">No commission yet. Add a rule below for each salesperson.</td></tr>}
                  {data!.rows.map((r) => (
                    <tr key={r.employee.id}>
                      <td className="px-5 py-2"><span className="font-medium">{r.employee.name}</span> <span className="text-xs text-gray-500">{r.employee.employee_code}</span></td>
                      <td className="px-5 py-2 text-right">{money(r.sales)}</td><td className="px-5 py-2 text-right font-medium">{money(r.earned)}</td>
                      <td className="px-5 py-2 text-right">{money(r.pending)}</td><td className="px-5 py-2 text-right text-gray-500">{money(r.in_payroll)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <ResourcePage<Rule>
        title="Commission rules" subtitle="One rule per person. They need a login so their sales can be traced to them."
        endpoint="/commission-rules" module="commission" singular="rule"
        columns={[
          { key: 'employee', header: 'Staff', cell: (r) => r.employee?.name ?? '—' },
          { key: 'rate', header: 'Rate', align: 'right', cell: (r) => `${Number(r.rate)}%` },
          { key: 'min_sale', header: 'Only sales over', align: 'right', cell: (r) => (Number(r.min_sale) ? money(r.min_sale) : '—') },
          { key: 'active', header: 'On', cell: (r) => (r.active ? 'Yes' : 'No') },
        ]}
        fields={[
          { name: 'employee_id', label: 'Staff member', type: 'select', required: true, createOnly: true, optionsFrom: { endpoint: '/employees' } },
          { name: 'rate', label: 'Commission %', type: 'number', step: '0.01', required: true },
          { name: 'min_sale', label: 'Only on sales over', type: 'number', step: '0.01', defaultValue: 0 },
          { name: 'active', label: 'Rule is on', type: 'checkbox', defaultValue: true },
        ]}
      />
    </div>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-xl font-semibold text-gray-900">{value}</p></div>
)
