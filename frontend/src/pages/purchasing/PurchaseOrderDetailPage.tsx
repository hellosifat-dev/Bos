import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Printer } from 'lucide-react'
import { purchasingApi, type PurchaseOrder } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { usePermission } from '@/hooks/usePermission'
import { useAuthStore } from '@/stores/authStore'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { BillStatusBadge, PoStatusBadge, qty } from './purchasingUi'

const person = (p?: { first_name: string; last_name: string } | null) => (p ? `${p.first_name} ${p.last_name}`.trim() : null)

export function PurchaseOrderDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const me = useAuthStore((s) => s.user)
  const [receiving, setReceiving] = useState(false)
  const [returning, setReturning] = useState(false)
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState<'reject' | 'cancel' | null>(null)

  const { data: po, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['purchase-order', id], queryFn: () => purchasingApi.order(id!) })

  const done = (msg: string) => () => {
    toast.success(msg)
    qc.invalidateQueries({ queryKey: ['purchase-order', id] })
    qc.invalidateQueries({ queryKey: ['purchase-orders'] })
    qc.invalidateQueries({ queryKey: ['approvals'] })
    setReceiving(false); setReturning(false); setConfirm(null); setAmounts({}); setReference(''); setReason('')
  }
  const fail = (e: unknown) => toast.error(getErrorMessage(e))
  const lines = () => Object.entries(amounts).filter(([, q]) => Number(q) > 0).map(([item, q]) => ({ item_id: Number(item), quantity: Number(q) }))

  const approve = useMutation({ mutationFn: () => purchasingApi.approve(po!.id), onSuccess: done('Approved. Receive the goods when they arrive.'), onError: fail })
  const reject = useMutation({ mutationFn: () => purchasingApi.reject(po!.id), onSuccess: done('Purchase order rejected.'), onError: fail })
  const cancel = useMutation({ mutationFn: () => purchasingApi.cancel(po!.id), onSuccess: (r) => done(r.message)(), onError: fail })
  const receive = useMutation({
    mutationFn: () => purchasingApi.receive(po!.id, { lines: lines(), supplier_reference: reference || undefined }),
    onSuccess: (r) => done(r.message)(), onError: fail,
  })
  const ret = useMutation({
    mutationFn: () => purchasingApi.returnItems(po!.id, { lines: lines(), reason: reason || undefined }),
    onSuccess: done('Returned to the supplier. What you owe went down.'), onError: fail,
  })

  if (isLoading) return <PageSpinner />
  if (error || !po) return <ErrorState error={error} title="Could not load this purchase order." onRetry={() => refetch()} retrying={isFetching} />

  const items = po.items ?? []
  const canReceive = ['approved', 'partial'].includes(po.status) && can('receive', 'purchasing')
  const canReturn = items.some((i) => Number(i.received_quantity) - Number(i.returned_quantity) > 0) && can('receive', 'purchasing')
  const ownOrder = !!me && String(po.created_by) === String(me.id)
  const openReceive = () => {
    setAmounts(Object.fromEntries(items.map((i) => [i.id, String(Math.max(Number(i.quantity) - Number(i.received_quantity), 0))])))
    setReceiving(true)
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button type="button" onClick={() => navigate('/app/purchase-orders')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to purchase orders
        </button>
        <PoStatusBadge status={po.status} />
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {po.status === 'pending' && can('approve', 'purchasing') && (
          <Button loading={approve.isPending} onClick={() => approve.mutate()} disabled={!!ownOrder && !can('edit', 'businesses')}
                  title={ownOrder ? 'Someone else must approve an order you raised.' : undefined}>Approve</Button>
        )}
        {po.status === 'pending' && can('reject', 'purchasing') && <Button variant="secondary" onClick={() => setConfirm('reject')}>Reject</Button>}
        {po.status === 'pending' && can('edit', 'purchasing') && <Button variant="secondary" onClick={() => navigate(`/app/purchase-orders/${po.id}/edit`)}>Edit</Button>}
        {canReceive && <Button onClick={openReceive}>Receive goods</Button>}
        {canReturn && <Button variant="secondary" onClick={() => { setAmounts({}); setReturning(true) }}>Return to supplier</Button>}
        {['pending', 'approved', 'partial'].includes(po.status) && can('cancel', 'purchasing') && (
          <Button variant="danger" onClick={() => setConfirm('cancel')}>{po.status === 'partial' ? 'Close order' : 'Cancel order'}</Button>
        )}
        <Button variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print</Button>
      </div>

      <Card>
        <div className="print-area space-y-6 text-sm">
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <p className="text-xs text-gray-500">Supplier</p>
              <Link to={`/app/suppliers/${po.supplier_id}`} className="text-lg font-semibold text-gray-900 hover:underline">{po.supplier?.name}</Link>
              <p className="text-gray-500">{[po.supplier?.phone, po.supplier?.email].filter(Boolean).join(', ')}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Purchase order {po.number}</p>
              <p className="text-gray-500">Ordered {formatDate(po.order_date)}{po.expected_date ? `, expected ${formatDate(po.expected_date)}` : ''}</p>
              <p className="text-gray-500">Deliver to {po.warehouse?.name}</p>
            </div>
          </div>
          <table className="w-full">
            <thead className="border-b text-left text-xs text-gray-500">
              <tr><th className="py-2">Item</th><th className="py-2 text-right">Ordered</th><th className="py-2 text-right">Received</th>
                <th className="py-2 text-right">Returned</th><th className="py-2 text-right">Unit cost</th><th className="py-2 text-right">Total</th></tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="py-2">{i.name}{i.sku && <span className="ml-2 text-xs text-gray-400">{i.sku}</span>}</td>
                  <td className="py-2 text-right">{qty(i.quantity)}</td>
                  <td className="py-2 text-right">{Number(i.received_quantity) ? qty(i.received_quantity) : '—'}</td>
                  <td className="py-2 text-right">{Number(i.returned_quantity) ? qty(i.returned_quantity) : '—'}</td>
                  <td className="py-2 text-right">{money(i.unit_cost)}</td>
                  <td className="py-2 text-right">{money(i.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ml-auto w-full max-w-xs space-y-1">
            <div className="flex justify-between font-semibold"><span>Order total</span><span>{money(po.total)}</span></div>
            <div className="flex justify-between text-gray-600"><span>Received</span><span>{money(po.received_total)}</span></div>
            {Number(po.returned_total) > 0 && <div className="flex justify-between text-gray-600"><span>Returned</span><span>-{money(po.returned_total)}</span></div>}
          </div>
          {po.notes && <p className="text-gray-600"><span className="font-medium">Notes:</span> {po.notes}</p>}
          <p className="text-xs text-gray-400">
            Raised by {person(po.creator) ?? 'someone'}{po.approver ? `, ${po.status === 'rejected' ? 'rejected' : 'approved'} by ${person(po.approver)}` : ''}
          </p>
        </div>
      </Card>

      {(po.bills?.length ?? 0) > 0 && (
        <Card padding="none" className="print:hidden">
          <h2 className="px-6 pt-5 font-semibold text-gray-900">Bills from this order</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="border-y bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="px-6 py-2">Bill</th><th className="px-6 py-2">Date</th><th className="px-6 py-2">Due</th><th className="px-6 py-2">Status</th><th className="px-6 py-2 text-right">Owed</th></tr>
            </thead>
            <tbody className="divide-y">
              {po.bills!.map((b) => (
                <tr key={b.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/app/bills/${b.id}`)}>
                  <td className="px-6 py-2 font-medium text-primary-700">{b.number}</td>
                  <td className="px-6 py-2">{formatDate(b.bill_date)}</td>
                  <td className="px-6 py-2">{formatDate(b.due_date)}</td>
                  <td className="px-6 py-2"><BillStatusBadge status={b.status} /></td>
                  <td className="px-6 py-2 text-right">{money(b.balance_due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <QtyModal
        open={receiving} onClose={() => setReceiving(false)} po={po} title="Receive goods"
        subtitle="Count what arrived. Stock goes up and a bill is raised for what you received."
        max={(i) => Number(i.quantity) - Number(i.received_quantity)} amounts={amounts} setAmounts={setAmounts}
        extra={<Input label="Supplier's invoice number" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" />}
        confirm="Receive" loading={receive.isPending} onConfirm={() => receive.mutate()}
      />
      <QtyModal
        open={returning} onClose={() => setReturning(false)} po={po} title="Return to supplier"
        subtitle="Stock goes down and the value comes off what you owe this supplier."
        max={(i) => Number(i.received_quantity) - Number(i.returned_quantity)} amounts={amounts} setAmounts={setAmounts}
        extra={<Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. damaged, wrong item" />}
        confirm="Return" loading={ret.isPending} onConfirm={() => ret.mutate()}
      />
      <ConfirmDialog
        open={confirm !== null} onClose={() => setConfirm(null)} variant="danger"
        title={confirm === 'reject' ? `Reject ${po.number}?` : po.status === 'partial' ? `Close ${po.number}?` : `Cancel ${po.number}?`}
        confirmLabel={confirm === 'reject' ? 'Reject' : po.status === 'partial' ? 'Close order' : 'Cancel order'}
        loading={reject.isPending || cancel.isPending}
        onConfirm={() => (confirm === 'reject' ? reject.mutate() : cancel.mutate())}
      >
        {po.status === 'partial' ? 'What already arrived stays in stock. Nothing more is expected on this order.' : 'The order will not go ahead.'}
      </ConfirmDialog>
    </div>
  )
}

function QtyModal({ open, onClose, po, title, subtitle, max, amounts, setAmounts, extra, confirm, loading, onConfirm }: {
  open: boolean; onClose: () => void; po: PurchaseOrder; title: string; subtitle: string
  max: (i: NonNullable<PurchaseOrder['items']>[number]) => number
  amounts: Record<number, string>; setAmounts: (a: Record<number, string>) => void
  extra: React.ReactNode; confirm: string; loading: boolean; onConfirm: () => void
}) {
  const items = (po.items ?? []).filter((i) => max(i) > 0)
  const value = items.reduce((s, i) => s + Math.min(Number(amounts[i.id] || 0), max(i)) * Number(i.unit_cost), 0)
  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button loading={loading} disabled={value <= 0} onClick={onConfirm}>{confirm} {money(value)}</Button></>}>
      <div className="space-y-4">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-gray-500"><tr><th className="pb-2">Item</th><th className="pb-2 text-right">Up to</th><th className="w-28 pb-2">Quantity</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td className="py-1">{i.name}</td>
                <td className="py-1 text-right text-gray-500">{qty(max(i))}</td>
                <td className="py-1 pl-3">
                  <Input type="number" min="0" max={max(i)} step="any" aria-label={`Quantity of ${i.name}`} value={amounts[i.id] ?? ''}
                         onChange={(e) => setAmounts({ ...amounts, [i.id]: e.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {extra}
      </div>
    </Modal>
  )
}
