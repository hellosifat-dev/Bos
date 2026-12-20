import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Check, Flame, RotateCcw } from 'lucide-react'
import { restaurantApi, minutesSince, type DishStatus, type KitchenTicket } from '@/api/restaurant'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage } from '@/utils/format'

/** Kitchen display: every ticket sent from the floor, oldest first. Refreshes by itself. */
export function KitchenPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const cook = can('edit', 'kitchen')
  const { data, isLoading, error, refetch, dataUpdatedAt } = useQuery({ queryKey: ['kitchen'], queryFn: restaurantApi.kitchen, refetchInterval: 10_000 })
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(t) }, [])

  const move = useMutation({
    mutationFn: async (v: { ids: number[]; status: DishStatus }) => { for (const id of v.ids) await restaurantApi.dish(id, v.status) },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['kitchen'] }); qc.invalidateQueries({ queryKey: ['floor'] }) },
    onError: (e) => { toast.error(getErrorMessage(e)); refetch() },
  })

  if (isLoading) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} title="Could not load the kitchen." onRetry={() => refetch()} />

  const waiting = data.reduce((n, t) => n + t.items.filter((i) => i.status !== 'ready').length, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Kitchen</h1>
          <p className="text-sm text-gray-500">{waiting === 0 ? 'All caught up.' : `${waiting} ${waiting === 1 ? 'dish' : 'dishes'} to cook on ${data.length} ${data.length === 1 ? 'ticket' : 'tickets'}.`}</p>
        </div>
        <p className="text-xs text-gray-400" aria-live="polite">Updated {new Date(dataUpdatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</p>
      </div>

      {data.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-12 text-center text-gray-500">No orders waiting. New tickets appear here as soon as the floor sends them.</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {[...data].sort((a, b) => Number(isDone(a)) - Number(isDone(b))).map((t) => <Ticket key={t.tab_id} ticket={t} cook={cook} busy={move.isPending} onMove={(ids, status) => move.mutate({ ids, status })} />)}
        </div>
      )}
    </div>
  )
}

const isDone = (t: KitchenTicket) => t.items.every((i) => i.status === 'ready')

function Ticket({ ticket, cook, busy, onMove }: { ticket: KitchenTicket; cook: boolean; busy: boolean; onMove: (ids: number[], status: DishStatus) => void }) {
  const open = ticket.items.filter((i) => i.status !== 'ready')
  const done = open.length === 0
  const age = minutesSince(ticket.sent_at)
  const late = !done && age >= 20
  return (
    <article className={`flex flex-col rounded-xl border-2 bg-white ${done ? 'border-green-300' : late ? 'border-red-400' : age >= 10 ? 'border-amber-300' : 'border-gray-200'}`}>
      <header className={`flex items-center justify-between rounded-t-[10px] px-4 py-2.5 ${done ? 'bg-green-50' : late ? 'bg-red-50' : 'bg-gray-50'}`}>
        <span>
          <span className="block text-lg font-bold text-gray-900">{ticket.name}</span>
          <span className="text-xs text-gray-500">{ticket.number}{ticket.guests > 1 ? `, ${ticket.guests} guests` : ''}</span>
        </span>
        {done
          ? <span className="text-sm font-semibold text-green-700">Waiting for pickup</span>
          : <span className={`text-xl font-bold tabular-nums ${late ? 'text-red-600' : 'text-gray-700'}`} title="Minutes since sent">{age}′</span>}
      </header>
      <ul className="flex-1 divide-y divide-gray-100">
        {ticket.items.map((i) => (
          <li key={i.id} className={`flex items-start gap-3 px-4 py-3 ${i.status === 'ready' ? 'bg-green-50' : ''}`}>
            <span className="w-8 shrink-0 text-lg font-bold tabular-nums text-gray-900">{Number(i.quantity)}×</span>
            <span className="min-w-0 flex-1">
              <span className={`block font-semibold ${i.status === 'ready' ? 'text-green-800 line-through decoration-2' : 'text-gray-900'}`}>{i.name}</span>
              {i.options?.length ? <span className="block text-sm text-gray-700">{i.options.map((o) => `+ ${o.name}`).join(', ')}</span> : null}
              {i.note && <span className="mt-0.5 block rounded bg-amber-50 px-1.5 py-0.5 text-sm font-medium text-amber-900">{i.note}</span>}
            </span>
            {cook && (
              i.status === 'sent' ? (
                <button type="button" disabled={busy} onClick={() => onMove([i.id], 'preparing')} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <Flame className="h-4 w-4" aria-hidden />Start
                </button>
              ) : i.status === 'preparing' ? (
                <button type="button" disabled={busy} onClick={() => onMove([i.id], 'ready')} className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-green-700">
                  <Check className="h-4 w-4" aria-hidden />Ready
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => onMove([i.id], 'preparing')} aria-label={`Undo ready for ${i.name}`} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                  <RotateCcw className="h-4 w-4" />
                </button>
              )
            )}
          </li>
        ))}
      </ul>
      {cook && open.length > 1 && (
        <footer className="border-t p-3">
          <button type="button" disabled={busy} onClick={() => onMove(open.map((i) => i.id), 'ready')}
                  className="w-full rounded-lg bg-gray-900 py-2 text-sm font-medium text-white hover:bg-gray-800">All ready</button>
        </footer>
      )}
    </article>
  )
}
