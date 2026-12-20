import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { activityTypes, crmApi, personName, type Activity } from '@/api/crm'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import toast from 'react-hot-toast'
import { getErrorMessage } from '@/utils/format'
import { ActivityIcon, isLate, whenLabel } from './crmUi'

const tabs = [
  { key: 'overdue', label: 'Overdue' }, { key: 'today', label: 'Today' }, { key: 'upcoming', label: 'Coming up' }, { key: 'done', label: 'Done' },
] as const
const subjectLink = (a: Activity) =>
  a.subject_kind === 'deal' ? `/app/crm/deals/${a.subject_id}` : a.subject_kind === 'customer' ? `/app/customers/${a.subject_id}` : a.subject_kind === 'lead' ? '/app/crm/leads' : null

export function ActivitiesPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [view, setView] = useState<(typeof tabs)[number]['key']>('today')
  const [mine, setMine] = useState(true)
  const [title, setTitle] = useState('')
  const [type, setType] = useState('task')
  const [due, setDue] = useState('')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['activities', view, mine], placeholderData: keepPreviousData,
    queryFn: () => crmApi.activities({ view, mine: mine ? 1 : undefined, per_page: 100 }),
  })
  const counts = useQuery({
    queryKey: ['activities', 'counts', mine],
    queryFn: async () => Object.fromEntries(await Promise.all(['overdue', 'today'].map(async (v) => [v, (await crmApi.activities({ view: v, mine: mine ? 1 : undefined, per_page: 1 })).meta.total]))),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['activities'] })
  const toggle = useMutation({ mutationFn: (a: Activity) => crmApi.completeActivity(a.id, !!a.done_at), onSuccess: refresh })
  const add = useMutation({
    mutationFn: () => crmApi.createActivity({ type, title, due_at: due || null }),
    onSuccess: () => { setTitle(''); setDue(''); toast.success('Added.'); refresh() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Follow-ups</h1>
          <p className="text-sm text-gray-500">Calls, meetings and tasks with customers and leads.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" className="rounded border-gray-300" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine
        </label>
      </div>

      {can('create', 'crm') && (
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-[8rem_1fr_12rem_auto]" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate() }}>
          <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} options={activityTypes.filter((t) => t.value !== 'note')} />
          <Input aria-label="What to do" placeholder="e.g. Send price list to Rahman Stores" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input aria-label="When" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          <Button type="submit" loading={add.isPending} disabled={!title.trim()}>Add</Button>
        </form>
      )}

      <div role="tablist" className="flex gap-1 border-b">
        {tabs.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={view === t.key} onClick={() => setView(t.key)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm ${view === t.key ? 'border-primary-600 font-medium text-primary-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            {t.label}{counts.data?.[t.key] ? <span className={`ml-1.5 rounded-full px-1.5 text-xs ${t.key === 'overdue' ? 'bg-red-100 text-red-700' : 'bg-gray-100'}`}>{counts.data[t.key]}</span> : null}
          </button>
        ))}
      </div>

      <Card padding="none">
        {isLoading ? <div className="p-8"><Spinner /></div> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : (data?.data.length ?? 0) === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">{view === 'overdue' ? 'Nothing overdue. Well done.' : view === 'today' ? 'Nothing due today.' : 'Nothing here.'}</p>
        ) : (
          <ul className="divide-y">
            {data!.data.map((a) => {
              const link = subjectLink(a)
              return (
                <li key={a.id} className="flex items-start gap-3 px-5 py-3">
                  <input type="checkbox" className="mt-1 rounded border-gray-300" aria-label={`Mark "${a.title}" done`} checked={!!a.done_at}
                         disabled={!can('edit', 'crm')} onChange={() => toggle.mutate(a)} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${a.done_at ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{a.title}</p>
                    <p className="text-xs text-gray-500">
                      <span className={isLate(a) ? 'font-medium text-red-600' : ''}>{whenLabel(a.due_at)}</span>
                      {a.subject_name && <> · {link ? <Link className="text-primary-700 hover:underline" to={link}>{a.subject_name}</Link> : a.subject_name}</>}
                      {!mine && a.assignee ? ` · ${personName(a.assignee)}` : ''}
                    </p>
                  </div>
                  <ActivityIcon type={a.type} />
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
