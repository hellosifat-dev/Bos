import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, LifeBuoy, ShoppingCart } from 'lucide-react'
import { crmApi, marketingApi } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, money } from '@/utils/format'
import { ActivityPanel } from '../crm/ActivityPanel'
import { supportApi } from '@/api/support'
import { TicketFormModal } from '../support/SupportPage'
import { TicketStatusBadge } from '../support/supportUi'

export function CustomerDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { can } = usePermission()
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['customer-statement', id], queryFn: () => crmApi.statement(id!) })
  const loyalty = useQuery({ queryKey: ['loyalty-history', id], queryFn: () => marketingApi.history(id!) })
  const tickets = useQuery({ queryKey: ['tickets', { customer_id: id }], queryFn: () => supportApi.tickets({ customer_id: id, per_page: 8 }), enabled: can('view', 'support') })
  const [ticketOpen, setTicketOpen] = useState(false)

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load this customer." onRetry={() => refetch()} retrying={isFetching} />
  const c = data.customer
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <button type="button" onClick={() => navigate('/app/customers')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 print:hidden">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to customers
      </button>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{c.name}</h1>
          <p className="text-sm text-gray-500">{[c.customer_group, c.phone, c.email].filter(Boolean).join(' · ')}</p>
          <p className="text-sm text-gray-500">{c.payment_terms_days ? `Pays within ${c.payment_terms_days} days` : 'Pays on the spot'}{c.birthday ? ` · birthday ${formatDate(c.birthday)}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {can('create', 'support') && <Button variant="secondary" icon={<LifeBuoy className="h-4 w-4" />} onClick={() => setTicketOpen(true)}>New ticket</Button>}
          {can('create', 'quotations') && <Button variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => navigate(`/app/quotations/new?customer=${c.id}`)}>New quotation</Button>}
          {can('create', 'orders') && <Button icon={<ShoppingCart className="h-4 w-4" />} onClick={() => navigate(`/app/orders/new?customer=${c.id}`)}>New order</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Owes now" value={money(Math.max(data.balance, 0))} tone={data.balance > 0 ? 'text-gray-900' : undefined} />
        <Stat label="Overdue" value={money(data.overdue)} tone={data.overdue > 0 ? 'text-red-600' : undefined} />
        <Stat label="Credit left" value={data.available_credit === null ? 'No limit' : money(data.available_credit)} tone={data.available_credit !== null && data.available_credit < 0 ? 'text-red-600' : undefined} />
        <Stat label="Loyalty points" value={Number(c.loyalty_points).toLocaleString()} />
      </div>

      {data.open_invoices.length > 0 && (
        <Card padding="none">
          <h2 className="px-5 pt-4 font-semibold text-gray-900">Unpaid invoices</h2>
          <table className="mt-2 w-full text-sm">
            <thead className="border-y bg-gray-50 text-left text-xs text-gray-500"><tr><th className="px-5 py-2">Invoice</th><th className="px-5 py-2">Due</th><th className="px-5 py-2 text-right">Total</th><th className="px-5 py-2 text-right">Still owed</th></tr></thead>
            <tbody className="divide-y">
              {data.open_invoices.map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/app/orders/${o.id}`)}>
                  <td className="px-5 py-2 font-medium text-primary-700">{o.number}</td>
                  <td className={`px-5 py-2 ${o.due_date && o.due_date < today ? 'font-medium text-red-600' : ''}`}>{o.due_date ? formatDate(o.due_date) : 'On sale'}</td>
                  <td className="px-5 py-2 text-right">{money(o.total)}</td><td className="px-5 py-2 text-right font-medium">{money(o.balance_due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card padding="none">
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="font-semibold text-gray-900">Statement</h2>
          <Button variant="ghost" size="sm" className="print:hidden" onClick={() => window.print()}>Print</Button>
        </div>
        {data.lines.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">No sales yet.</p> : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[560px] text-sm">
              <thead className="border-y bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="px-5 py-2">Date</th><th className="px-5 py-2">What</th><th className="px-5 py-2 text-right">Charged</th><th className="px-5 py-2 text-right">Paid</th><th className="px-5 py-2 text-right">Balance</th></tr>
              </thead>
              <tbody className="divide-y">
                {data.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="px-5 py-2 text-gray-500">{formatDate(l.date)}</td>
                    <td className="px-5 py-2"><Link className="hover:underline" to={`/app/orders/${l.order_id}`}>{l.description}</Link></td>
                    <td className="px-5 py-2 text-right">{l.debit ? money(l.debit) : ''}</td>
                    <td className="px-5 py-2 text-right text-green-700">{l.credit ? money(l.credit) : ''}</td>
                    <td className="px-5 py-2 text-right font-medium">{money(l.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {can('view', 'support') && (tickets.data?.data.length ?? 0) > 0 && (
        <Card padding="none" className="print:hidden">
          <h2 className="px-5 pt-4 font-semibold text-gray-900">Support tickets</h2>
          <ul className="mt-2 divide-y border-t">
            {tickets.data!.data.map((t) => (
              <li key={t.id}><Link to={`/app/support/${t.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm hover:bg-gray-50">
                <span className="min-w-0 truncate"><span className="mr-2 font-mono text-xs text-gray-400">{t.number}</span>{t.subject}<span className="ml-2 text-xs text-gray-500">{formatDate(t.created_at)}</span></span>
                <TicketStatusBadge status={t.status} />
              </Link></li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 print:hidden">
        <ActivityPanel subject="customer" id={c.id} />
        <Card padding="none">
          <h2 className="px-5 pt-4 font-semibold text-gray-900">Points history</h2>
          {(loyalty.data?.transactions.length ?? 0) === 0 ? <p className="px-5 py-6 text-sm text-gray-500">No points yet.</p> : (
            <ul className="mt-2 divide-y border-t">
              {loyalty.data!.transactions.slice(0, 12).map((t) => (
                <li key={t.id} className="flex justify-between px-5 py-2 text-sm">
                  <span>{t.note ?? t.type}<span className="block text-xs text-gray-500">{formatDate(t.created_at)}</span></span>
                  <span className={Number(t.points) < 0 ? 'text-red-600' : 'text-green-700'}>{Number(t.points) > 0 ? '+' : ''}{Number(t.points)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <TicketFormModal open={ticketOpen} onClose={() => setTicketOpen(false)} customer={c} onOpened={(t) => navigate(`/app/support/${t.id}`)} />
    </div>
  )
}

const Stat = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">{label}</p><p className={`mt-1 text-xl font-semibold ${tone ?? 'text-gray-900'}`}>{value}</p></div>
)
