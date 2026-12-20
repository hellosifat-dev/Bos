import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Plus } from 'lucide-react'
import { crmApi, personName, type Board, type Deal } from '@/api/crm'
import type { Customer } from '@/api/sales'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'

export function DealsBoardPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [mine, setMine] = useState(false)
  const [creating, setCreating] = useState(false)
  const [dragged, setDragged] = useState<Deal | null>(null)
  const [losing, setLosing] = useState<{ deal: Deal; stageId: number } | null>(null)
  const [reason, setReason] = useState('')

  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['deal-board', mine], queryFn: () => crmApi.board(mine) })

  const move = useMutation({
    mutationFn: ({ deal, stageId, lost }: { deal: Deal; stageId: number; lost?: string }) => crmApi.moveDeal(deal.id, stageId, lost),
    onMutate: async ({ deal, stageId }) => {
      // Move the card at once; the server answer replaces it.
      await qc.cancelQueries({ queryKey: ['deal-board', mine] })
      const prev = qc.getQueryData<Board>(['deal-board', mine])
      if (prev) {
        qc.setQueryData<Board>(['deal-board', mine], {
          ...prev,
          stages: prev.stages.map((s) => ({ ...s, deals: s.id === stageId ? [{ ...deal, stage_id: stageId }, ...s.deals.filter((d) => d.id !== deal.id)] : s.deals.filter((d) => d.id !== deal.id) })),
        })
      }
      return { prev }
    },
    onSuccess: (r) => toast.success(r.message),
    onError: (e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(['deal-board', mine], ctx.prev); toast.error(getErrorMessage(e)) },
    onSettled: () => { qc.invalidateQueries({ queryKey: ['deal-board'] }); setLosing(null); setReason('') },
  })

  const drop = (deal: Deal, stageId: number) => {
    if (deal.stage_id === stageId) return
    const stage = data?.stages.find((s) => s.id === stageId)
    if (stage?.kind === 'lost') { setLosing({ deal, stageId }); return }
    move.mutate({ deal, stageId })
  }

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load the pipeline." onRetry={() => refetch()} retrying={isFetching} />
  const editable = can('edit', 'crm')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Deals</h1>
          <p className="text-sm text-gray-500">
            {money(data.open_value)} in open deals, about {money(data.weighted_value)} likely to close. Drag a card to move it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" className="rounded border-gray-300" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine
          </label>
          {can('create', 'crm') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New deal</Button>}
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="flex min-w-max gap-3">
          {data.stages.map((stage) => (
            <section key={stage.id} aria-label={stage.name}
                     onDragOver={(e) => { if (editable && dragged) e.preventDefault() }}
                     onDrop={() => { if (dragged) drop(dragged, stage.id); setDragged(null) }}
                     className={`flex w-72 shrink-0 flex-col rounded-xl border ${stage.kind === 'won' ? 'border-green-200 bg-green-50/60' : stage.kind === 'lost' ? 'border-gray-200 bg-gray-100/60' : 'border-gray-200 bg-gray-50'}`}>
              <header className="flex items-baseline justify-between px-3 pb-2 pt-3">
                <h2 className="text-sm font-semibold text-gray-800">{stage.name} <span className="font-normal text-gray-400">{stage.deals.length}</span></h2>
                <span className="text-xs text-gray-500">{money(stage.value)}</span>
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-3">
                {stage.deals.length === 0 && <p className="px-2 py-6 text-center text-xs text-gray-400">{stage.kind === 'open' ? 'No deals here.' : 'Closed in the last 30 days show here.'}</p>}
                {stage.deals.map((deal) => (
                  <article key={deal.id} draggable={editable} onDragStart={() => setDragged(deal)} onDragEnd={() => setDragged(null)}
                           className={`rounded-lg border border-gray-200 bg-white p-3 shadow-sm ${editable ? 'cursor-grab active:cursor-grabbing' : ''} ${dragged?.id === deal.id ? 'opacity-50' : ''}`}>
                    <button type="button" className="block w-full text-left" onClick={() => navigate(`/app/crm/deals/${deal.id}`)}>
                      <p className="font-medium text-gray-900 hover:underline">{deal.title}</p>
                      <p className="text-xs text-gray-500">{deal.customer?.name ?? 'No customer yet'}</p>
                    </button>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-gray-800">{money(deal.value)}</span>
                      <span className={deal.status === 'open' && deal.expected_close && deal.expected_close < new Date().toISOString().slice(0, 10) ? 'text-red-600' : 'text-gray-500'}>
                        {deal.expected_close ? formatDate(deal.expected_close) : personName(deal.owner)}
                      </span>
                    </div>
                    {editable && (
                      <Select aria-label={`Move ${deal.title}`} className="mt-2" value={String(stage.id)}
                              onChange={(e) => drop(deal, Number(e.target.value))}
                              options={data.stages.map((s) => ({ value: String(s.id), label: s.id === stage.id ? `In ${s.name}` : `Move to ${s.name}` }))} />
                    )}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <NewDealModal open={creating} onClose={() => setCreating(false)} stages={data.stages} />
      <Modal open={!!losing} onClose={() => setLosing(null)} title={`Mark "${losing?.deal.title}" lost?`}
             footer={<><Button variant="secondary" onClick={() => setLosing(null)}>Cancel</Button>
               <Button variant="danger" loading={move.isPending} onClick={() => losing && move.mutate({ deal: losing.deal, stageId: losing.stageId, lost: reason || undefined })}>Mark lost</Button></>}>
        <Input label="Why was it lost?" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. price too high, chose a competitor" />
      </Modal>
    </div>
  )
}

function NewDealModal({ open, onClose, stages }: { open: boolean; onClose: () => void; stages: Board['stages'] }) {
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [value, setValue] = useState('')
  const [close, setClose] = useState('')
  const [stage, setStage] = useState('')
  const save = useMutation({
    mutationFn: () => crmApi.createDeal({
      title, customer_id: customer ? Number(customer.id) : null, value: value || '0', expected_close: close || null,
      ...(stage ? { stage_id: Number(stage) } : {}),
    }),
    onSuccess: () => { toast.success('Deal added.'); qc.invalidateQueries({ queryKey: ['deal-board'] }); onClose(); setTitle(''); setCustomer(null); setValue(''); setClose('') },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title="New deal"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!title.trim()} loading={save.isPending} onClick={() => save.mutate()}>Add deal</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="What are you selling? *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 40 office chairs for Delta" /></div>
        <div className="sm:col-span-2">
          <AsyncCombobox<Customer> label="Customer" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={setCustomer} getLabel={(c) => c.name} nullLabel="No customer yet" />
        </div>
        <Input label="Value" type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
        <Input label="Expected to close" type="date" value={close} onChange={(e) => setClose(e.target.value)} />
        <Select label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} placeholder="First stage"
                options={stages.filter((s) => s.kind === 'open').map((s) => ({ value: String(s.id), label: s.name }))} />
      </div>
    </Modal>
  )
}
