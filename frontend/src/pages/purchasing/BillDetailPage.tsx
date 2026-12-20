import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft } from 'lucide-react'
import { payMethods, purchasingApi } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, formatDateTime, getErrorMessage, money } from '@/utils/format'
import { BillStatusBadge, isOverdue } from './purchasingUi'

export function BillDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [paying, setPaying] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('bank')
  const [reference, setReference] = useState('')

  const { data: bill, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['bill', id], queryFn: () => purchasingApi.bill(id!) })
  const pay = useMutation({
    mutationFn: () => purchasingApi.pay(bill!.id, { amount: Number(amount), method, reference: reference || undefined }),
    onSuccess: () => {
      toast.success('Payment recorded.')
      qc.invalidateQueries({ queryKey: ['bill', id] })
      qc.invalidateQueries({ queryKey: ['bills'] })
      setPaying(false); setReference('')
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) return <PageSpinner />
  if (error || !bill) return <ErrorState error={error} title="Could not load this bill." onRetry={() => refetch()} retrying={isFetching} />

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => navigate('/app/bills')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to bills
        </button>
        <BillStatusBadge status={bill.status} />
      </div>

      <Card>
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <p className="text-xs text-gray-500">From</p>
              <Link to={`/app/suppliers/${bill.supplier_id}`} className="text-lg font-semibold text-gray-900 hover:underline">{bill.supplier?.name}</Link>
              <p className="text-gray-500">{bill.description}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Bill {bill.number}</p>
              {bill.supplier_reference && <p className="text-gray-500">Their invoice {bill.supplier_reference}</p>}
              <p className="text-gray-500">Dated {formatDate(bill.bill_date)}</p>
              <p className={isOverdue(bill) ? 'font-medium text-red-600' : 'text-gray-500'}>Due {formatDate(bill.due_date)}{isOverdue(bill) ? ' (overdue)' : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-600">
            {bill.purchase_order && <span>Purchase order <Link className="text-primary-700 hover:underline" to={`/app/purchase-orders/${bill.purchase_order.id}`}>{bill.purchase_order.number}</Link></span>}
            {bill.account && <span>Booked to {bill.account.code} · {bill.account.name}</span>}
          </div>
          <div className="ml-auto w-full max-w-xs space-y-1">
            <div className="flex justify-between"><span className="text-gray-500">Total</span><span>{money(bill.total)}</span></div>
            {Number(bill.returned_total) > 0 && <div className="flex justify-between"><span className="text-gray-500">Goods returned</span><span>-{money(bill.returned_total)}</span></div>}
            <div className="flex justify-between"><span className="text-gray-500">Paid</span><span>-{money(bill.paid_total)}</span></div>
            <div className="flex justify-between border-t pt-1 text-base font-semibold">
              <span>{bill.balance_due < 0 ? 'Supplier owes you' : 'Still owed'}</span><span>{money(Math.abs(bill.balance_due))}</span>
            </div>
          </div>
          {bill.balance_due > 0 && can('pay', 'purchasing') && (
            <div className="flex justify-end"><Button onClick={() => { setAmount(String(bill.balance_due)); setPaying(true) }}>Pay this bill</Button></div>
          )}
        </div>
      </Card>

      <Card padding="none">
        <h2 className="px-6 pt-5 font-semibold text-gray-900">Payments</h2>
        {(bill.payments?.length ?? 0) === 0 ? <p className="px-6 py-5 text-sm text-gray-500">No payments yet.</p> : (
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y border-t">
              {bill.payments!.map((p) => (
                <tr key={p.id}>
                  <td className="px-6 py-2">{formatDateTime(p.paid_at)}</td>
                  <td className="px-6 py-2 capitalize">{p.method}{p.reference ? ` · ${p.reference}` : ''}</td>
                  <td className="px-6 py-2 text-gray-500">{p.payer ? `${p.payer.first_name} ${p.payer.last_name}` : ''}</td>
                  <td className="px-6 py-2 text-right font-medium">{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={paying} onClose={() => setPaying(false)} title={`Pay ${bill.supplier?.name ?? 'supplier'}`} subtitle={`Bill ${bill.number}, ${money(bill.balance_due)} owed`}
             footer={<><Button variant="secondary" onClick={() => setPaying(false)}>Cancel</Button>
               <Button loading={pay.isPending} disabled={!(Number(amount) > 0)} onClick={() => pay.mutate()}>Record payment</Button></>}>
        <div className="space-y-4">
          <Input label="Amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} options={payMethods} />
          <Input label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction or cheque number" />
        </div>
      </Modal>
    </div>
  )
}
