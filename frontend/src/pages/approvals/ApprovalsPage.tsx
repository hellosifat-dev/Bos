import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { CheckCircle2, CalendarOff, Receipt, Banknote, Inbox } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { approvalsApi, type ApprovalItem } from '@/api/superapp'
import { useAuthStore } from '@/stores/authStore'
import { money } from '@/utils/format'
import { getErrorMessage } from '@/utils/format'

const typeIcon: Record<string, React.ElementType> = { leave: CalendarOff, expense: Receipt, payroll: Banknote }

/** Everything waiting on this person's decision, from every app, in one list. */
export function ApprovalsPage() {
  const business = useAuthStore((s) => s.currentBusiness)
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['approvals', business?.id],
    queryFn: approvalsApi.list,
    enabled: !!business,
  })

  const decide = useMutation({
    mutationFn: ({ path }: { path: string; approve: boolean; item: ApprovalItem }) => approvalsApi.decide(path),
    onSuccess: (_r, v) => {
      toast.success(`${v.item.label} ${v.approve ? 'approved' : 'rejected'}`)
      void qc.invalidateQueries({ queryKey: ['approvals'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Approvals</h1>
        <p className="mt-1 text-sm text-gray-500">Requests from every app that need your decision. Your own requests go to someone else.</p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data?.length ? (
        <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-green-500" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-gray-900">Nothing is waiting for you</p>
          <p className="mt-1 text-sm text-gray-500">New leave requests, expenses and payroll runs will show up here.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {data.map((item) => {
            const Icon = typeIcon[item.type] ?? Inbox
            const busy = decide.isPending && decide.variables?.item.key === item.key
            return (
              <li key={item.key} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="rounded-lg bg-gray-100 p-2 text-gray-600"><Icon className="h-5 w-5" aria-hidden="true" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-gray-500">{item.label} · {formatDistanceToNow(new Date(item.date), { addSuffix: true })}</p>
                    <Link to={item.link} className="block text-sm font-semibold text-gray-900 hover:text-primary-700">{item.title}</Link>
                    {item.detail && <p className="mt-0.5 text-sm text-gray-600">{item.detail}</p>}
                  </div>
                  {item.amount !== null && <p className="text-sm font-semibold tabular-nums text-gray-900">{money(item.amount)}</p>}
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  {item.reject && (
                    <Button variant="secondary" size="sm" disabled={busy}
                      onClick={() => decide.mutate({ path: item.reject!, approve: false, item })}>
                      Reject
                    </Button>
                  )}
                  <Button size="sm" loading={busy && decide.variables?.approve} disabled={busy}
                    onClick={() => decide.mutate({ path: item.approve, approve: true, item })}>
                    Approve
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
