import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, FileText } from 'lucide-react'
import apiClient from '@/api/client'
import { crmApi, personName, type Stage } from '@/api/crm'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { ActivityPanel } from './ActivityPanel'
import { QuoteStatusBadge } from './crmUi'

export function DealDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [losing, setLosing] = useState<Stage | null>(null)
  const [reason, setReason] = useState('')

  const { data: deal, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['deal', id], queryFn: () => crmApi.deal(id!) })
  const { data: stages = [] } = useQuery({
    queryKey: ['options', '/pipeline-stages'],
    queryFn: () => apiClient.get('/pipeline-stages', { params: { all: 1 } }).then((r) => r.data.data as Stage[]),
  })
  const move = useMutation({
    mutationFn: ({ stage, lost }: { stage: Stage; lost?: string }) => crmApi.moveDeal(deal!.id, stage.id, lost),
    onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ['deal', id] }); qc.invalidateQueries({ queryKey: ['deal-board'] }); setLosing(null) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) return <PageSpinner />
  if (error || !deal) return <ErrorState error={error} title="Could not load this deal." onRetry={() => refetch()} retrying={isFetching} />

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <button type="button" onClick={() => navigate('/app/crm/deals')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to deals
      </button>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{deal.title}</h1>
            <p className="text-sm text-gray-500">
              {deal.customer ? <Link className="text-primary-700 hover:underline" to={`/app/customers/${deal.customer.id}`}>{deal.customer.name}</Link> : 'No customer yet'}
              {deal.owner ? ` · ${personName(deal.owner)}` : ''}{deal.lead?.source ? ` · came via ${deal.lead.source.replace('_', ' ')}` : ''}
            </p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-semibold">{money(deal.value)}</p>
            <p className="text-sm text-gray-500">{deal.expected_close ? `Expected ${formatDate(deal.expected_close)}` : 'No close date'}</p>
            {deal.status !== 'open' && <Badge variant={deal.status === 'won' ? 'success' : 'default'}>{deal.status === 'won' ? 'Won' : `Lost${deal.lost_reason ? `: ${deal.lost_reason}` : ''}`}</Badge>}
          </div>
        </div>
        <ol className="mt-5 flex flex-wrap gap-2" aria-label="Stage">
          {stages.map((s) => {
            const current = s.id === deal.stage_id
            return (
              <li key={s.id}>
                <button type="button" disabled={current || !can('edit', 'crm') || move.isPending} aria-current={current ? 'step' : undefined}
                        onClick={() => (s.kind === 'lost' ? setLosing(s) : move.mutate({ stage: s }))}
                        className={`rounded-full border px-3 py-1 text-sm ${current ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60'}`}>
                  {s.name}
                </button>
              </li>
            )
          })}
        </ol>
        {deal.notes && <p className="mt-4 text-sm text-gray-600">{deal.notes}</p>}
      </Card>

      <Card padding="none">
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="font-semibold text-gray-900">Quotations</h2>
          {can('create', 'quotations') && deal.customer && (
            <Button size="sm" variant="secondary" icon={<FileText className="h-4 w-4" />}
                    onClick={() => navigate(`/app/quotations/new?customer=${deal.customer!.id}&deal=${deal.id}`)}>New quotation</Button>
          )}
        </div>
        {(deal.quotations?.length ?? 0) === 0 ? <p className="px-5 py-5 text-sm text-gray-500">{deal.customer ? 'No quotation yet.' : 'Add a customer to this deal to send a quotation.'}</p> : (
          <ul className="mt-2 divide-y border-t">
            {deal.quotations!.map((q) => (
              <li key={q.id}><Link to={`/app/quotations/${q.id}`} className="flex items-center justify-between px-5 py-3 text-sm hover:bg-gray-50">
                <span className="font-medium text-primary-700">{q.number}</span><span className="text-gray-500">{formatDate(q.quote_date)}</span>
                <QuoteStatusBadge status={q.status} /><span className="font-medium">{money(q.total)}</span>
              </Link></li>
            ))}
          </ul>
        )}
      </Card>

      <ActivityPanel subject="deal" id={deal.id} />

      <Modal open={!!losing} onClose={() => setLosing(null)} title="Mark this deal lost?"
             footer={<><Button variant="secondary" onClick={() => setLosing(null)}>Cancel</Button>
               <Button variant="danger" loading={move.isPending} onClick={() => losing && move.mutate({ stage: losing, lost: reason || undefined })}>Mark lost</Button></>}>
        <Input label="Why was it lost?" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. price too high" />
      </Modal>
    </div>
  )
}
