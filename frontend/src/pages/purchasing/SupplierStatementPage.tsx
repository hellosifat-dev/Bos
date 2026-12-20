import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Plus } from 'lucide-react'
import { purchasingApi } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, money } from '@/utils/format'

export function SupplierStatementPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { can } = usePermission()
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['supplier-statement', id], queryFn: () => purchasingApi.statement(id!) })

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load this supplier." onRetry={() => refetch()} retrying={isFetching} />
  const s = data.supplier

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <button type="button" onClick={() => navigate('/app/suppliers')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to suppliers
      </button>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{s.name}</h1>
          <p className="text-sm text-gray-500">{[s.contact_person, s.phone, s.email].filter(Boolean).join(', ') || 'No contact details yet'}</p>
          <p className="text-sm text-gray-500">{s.payment_terms_days ? `Pays ${s.payment_terms_days} days after delivery` : 'Pays on delivery'}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-gray-500">{data.balance >= 0 ? 'You owe' : 'They owe you'}</p>
          <p className={`text-2xl font-bold ${data.balance > 0 ? 'text-red-600' : 'text-gray-900'}`}>{money(Math.abs(data.balance))}</p>
        </div>
      </div>
      {can('create', 'purchasing') && (
        <div className="flex gap-2">
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate(`/app/purchase-orders/new?supplier=${s.id}`)}>New purchase order</Button>
          <Button variant="secondary" onClick={() => navigate(`/app/bills?new=1&supplier=${s.id}`)}>Record a bill</Button>
        </div>
      )}
      <Card padding="none">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="px-4 py-2">Date</th><th className="px-4 py-2">Reference</th><th className="px-4 py-2">What</th>
                <th className="px-4 py-2 text-right">Billed</th><th className="px-4 py-2 text-right">Paid or returned</th><th className="px-4 py-2 text-right">Balance</th></tr>
            </thead>
            <tbody className="divide-y">
              {data.lines.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">Nothing with this supplier yet.</td></tr>}
              {data.lines.map((l, i) => (
                <tr key={i}>
                  <td className="whitespace-nowrap px-4 py-2">{formatDate(l.date)}</td>
                  <td className="px-4 py-2"><Link className="text-primary-700 hover:underline" to={`/app/bills/${l.bill_id}`}>{l.reference}</Link></td>
                  <td className="px-4 py-2">{l.description}</td>
                  <td className="px-4 py-2 text-right">{l.credit ? money(l.credit) : ''}</td>
                  <td className="px-4 py-2 text-right">{l.debit ? money(l.debit) : ''}</td>
                  <td className="px-4 py-2 text-right font-medium">{money(l.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
