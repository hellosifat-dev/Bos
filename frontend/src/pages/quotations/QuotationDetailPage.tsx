import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Printer } from 'lucide-react'
import { crmApi } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useAuthStore } from '@/stores/authStore'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { QuoteStatusBadge } from '../crm/crmUi'

export function QuotationDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const business = useAuthStore((s) => s.currentBusiness)
  const [converting, setConverting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { data: q, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['quotation', id], queryFn: () => crmApi.quotation(id!) })

  const refresh = () => { qc.invalidateQueries({ queryKey: ['quotation', id] }); qc.invalidateQueries({ queryKey: ['quotations'] }); qc.invalidateQueries({ queryKey: ['deal-board'] }) }
  const status = useMutation({
    mutationFn: (s: 'sent' | 'accepted' | 'declined') => crmApi.setQuoteStatus(q!.id, s),
    onSuccess: (r) => { toast.success(r.message); refresh() }, onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  const convert = useMutation({
    mutationFn: (complete: boolean) => crmApi.convertQuote(q!.id, complete),
    onSuccess: (r) => { toast.success(r.message); refresh(); qc.invalidateQueries({ queryKey: ['orders'] }); navigate(`/app/orders/${r.data.id}`) },
    onError: (e: unknown) => { toast.error(getErrorMessage(e)); setConverting(false) },
  })
  const remove = useMutation({
    mutationFn: () => crmApi.deleteQuote(q!.id),
    onSuccess: () => { toast.success('Quotation deleted.'); qc.invalidateQueries({ queryKey: ['quotations'] }); navigate('/app/quotations') },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) return <PageSpinner />
  if (error || !q) return <ErrorState error={error} title="Could not load this quotation." onRetry={() => refetch()} retrying={isFetching} />
  const open = ['draft', 'sent'].includes(q.status)
  const edit = can('edit', 'quotations')

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <button type="button" onClick={() => navigate('/app/quotations')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to quotations
        </button>
        <QuoteStatusBadge status={q.status} expired={q.expired} />
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {open && edit && q.status === 'draft' && <Button loading={status.isPending} onClick={() => status.mutate('sent')}>Mark as sent</Button>}
        {open && edit && <Button variant={q.status === 'sent' ? 'primary' : 'secondary'} onClick={() => status.mutate('accepted')} disabled={q.expired}>Customer accepted</Button>}
        {['sent', 'accepted'].includes(q.status) && edit && can('create', 'orders') && <Button onClick={() => setConverting(true)}>Turn into invoice</Button>}
        {open && edit && <Button variant="secondary" onClick={() => navigate(`/app/quotations/${q.id}/edit`)}>Edit</Button>}
        {open && edit && <Button variant="secondary" onClick={() => status.mutate('declined')}>Customer declined</Button>}
        {q.status === 'draft' && can('delete', 'quotations') && <Button variant="danger" onClick={() => setDeleting(true)}>Delete</Button>}
        <Button variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print or save PDF</Button>
      </div>
      {q.order && (
        <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800 print:hidden">
          Turned into <Link className="font-medium underline" to={`/app/orders/${q.order.id}`}>{q.order.number}</Link>.
        </p>
      )}

      <Card>
        <div className="print-area space-y-6 text-sm">
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <p className="text-lg font-semibold">{business?.name}</p>
              <p className="text-gray-500">{[business?.phone, business?.email].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-semibold">Quotation {q.number}</p>
              <p className="text-gray-500">Dated {formatDate(q.quote_date)}</p>
              {q.valid_until && <p className={q.expired ? 'font-medium text-amber-700' : 'text-gray-500'}>Valid until {formatDate(q.valid_until)}</p>}
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-500">For</p>
            <Link to={`/app/customers/${q.customer_id}`} className="font-semibold text-gray-900 hover:underline">{q.customer?.name}</Link>
            <p className="text-gray-500">{[q.customer?.phone, q.customer?.email, q.customer?.address].filter(Boolean).join(', ')}</p>
          </div>
          <table className="w-full">
            <thead className="border-b text-left text-xs text-gray-500">
              <tr><th className="py-2">Item</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Price</th><th className="py-2 text-right">Discount</th><th className="py-2 text-right">VAT</th><th className="py-2 text-right">Total</th></tr>
            </thead>
            <tbody className="divide-y">
              {(q.items ?? []).map((i) => (
                <tr key={i.id}>
                  <td className="py-2">{i.name}</td><td className="py-2 text-right">{Number(i.quantity)}</td>
                  <td className="py-2 text-right">{money(i.unit_price)}</td><td className="py-2 text-right">{Number(i.discount) ? money(i.discount) : '—'}</td>
                  <td className="py-2 text-right">{Number(i.tax_rate) ? `${Number(i.tax_rate)}%` : '—'}</td><td className="py-2 text-right">{money(i.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ml-auto w-full max-w-xs space-y-1">
            <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>{money(q.subtotal)}</span></div>
            {Number(q.discount_total) > 0 && <div className="flex justify-between"><span className="text-gray-500">Discount</span><span>-{money(q.discount_total)}</span></div>}
            <div className="flex justify-between"><span className="text-gray-500">VAT</span><span>{money(q.tax_total)}</span></div>
            <div className="flex justify-between border-t pt-1 text-base font-semibold"><span>Total</span><span>{money(q.total)}</span></div>
          </div>
          {q.notes && <p className="text-gray-700">{q.notes}</p>}
          {q.terms && <p className="text-xs text-gray-500"><span className="font-medium">Terms:</span> {q.terms}</p>}
        </div>
      </Card>

      <Modal open={converting} onClose={() => setConverting(false)} title={`Turn ${q.number} into an order`}
             footer={<><Button variant="secondary" onClick={() => setConverting(false)}>Cancel</Button>
               <Button variant="secondary" loading={convert.isPending && convert.variables === false} onClick={() => convert.mutate(false)}>Draft order only</Button>
               <Button loading={convert.isPending && convert.variables === true} onClick={() => convert.mutate(true)}>Invoice now</Button></>}>
        <p className="text-sm text-gray-600">
          <span className="font-medium">Invoice now</span> takes the goods out of stock and records that {q.customer?.name} owes {money(q.total)}, due on their payment terms.
          A <span className="font-medium">draft order</span> waits until you complete it.
        </p>
      </Modal>
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} variant="danger" title={`Delete ${q.number}?`} confirmLabel="Delete"
                     loading={remove.isPending} onConfirm={() => remove.mutate()}>The draft will be gone.</ConfirmDialog>
    </div>
  )
}
