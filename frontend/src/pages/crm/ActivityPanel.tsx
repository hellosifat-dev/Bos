import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { activityTypes, crmApi, personName, type Activity } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage } from '@/utils/format'
import { ActivityIcon, isLate, whenLabel } from './crmUi'

/** Follow-ups and notes on one lead, deal or customer, with a quick way to add one. */
export function ActivityPanel({ subject, id }: { subject: 'lead' | 'deal' | 'customer'; id: number }) {
  const qc = useQueryClient()
  const { can } = usePermission()
  const key = ['activities', subject, id]
  const { data } = useQuery({ queryKey: key, queryFn: () => crmApi.activities({ subject_type: subject, subject_id: id, per_page: 50 }) })
  const [type, setType] = useState('call')
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')

  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['activities'] }) }
  const add = useMutation({
    mutationFn: () => crmApi.createActivity({ subject_type: subject, subject_id: id, type, title, due_at: due || null }),
    onSuccess: () => { setTitle(''); setDue(''); refresh() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  const toggle = useMutation({ mutationFn: (a: Activity) => crmApi.completeActivity(a.id, !!a.done_at), onSuccess: refresh })

  const rows = data?.data ?? []
  return (
    <Card padding="none">
      <h2 className="px-5 pt-4 font-semibold text-gray-900">Follow-ups and notes</h2>
      {can('create', 'crm') && (
        <form className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate() }}>
          <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} options={activityTypes} />
          <Input aria-label="What to do" placeholder={type === 'note' ? 'Write a note…' : 'e.g. Call to confirm the order'} value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="col-span-2 flex items-center justify-end gap-2">
            {type !== 'note' && <div className="min-w-0 flex-1"><Input aria-label="When" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></div>}
            <Button type="submit" loading={add.isPending} disabled={!title.trim()}>Add</Button>
          </div>
        </form>
      )}
      {rows.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">Nothing yet. Add the next step so it is not forgotten.</p> : (
        <ul className="divide-y">
          {rows.map((a) => (
            <li key={a.id} className="flex items-start gap-3 px-5 py-3">
              {a.type === 'note' ? <span className="mt-0.5"><ActivityIcon type="note" /></span> : (
                <input type="checkbox" className="mt-1 rounded border-gray-300" aria-label={`Mark "${a.title}" done`} checked={!!a.done_at}
                       disabled={!can('edit', 'crm')} onChange={() => toggle.mutate(a)} />
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-sm ${a.done_at && a.type !== 'note' ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{a.title}</p>
                <p className={`text-xs ${isLate(a) ? 'font-medium text-red-600' : 'text-gray-500'}`}>
                  {a.type === 'note' ? 'Note' : whenLabel(a.due_at)}{a.assignee ? ` · ${personName(a.assignee)}` : ''}
                </p>
              </div>
              {a.type !== 'note' && <ActivityIcon type={a.type} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
