import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, CheckSquare, Clock, Download, LayoutGrid, List, MessageSquare, Paperclip, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import {
  downloadDocument, fileSize, hours, isoDate, officeApi, personName, priorities, taskColumns,
  type Task, type TaskPriority, type TaskStatus,
} from '@/api/office'
import { useAuthStore } from '@/stores/authStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, timeAgo } from '@/utils/format'
import { Avatar, PersonSelect, PriorityMark, TaskStatusBadge, dueLabel, useTeam } from './officeUi'
import { TaskBoard, TaskFormModal } from './TaskBoard'

type View = 'mine' | 'late' | 'all' | 'made'

export function TasksPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const team = useTeam()
  const [view, setView] = useState<View>('mine')
  const [layout, setLayout] = useState<'list' | 'board'>('list')
  const [status, setStatus] = useState<TaskStatus | 'open' | ''>('open')
  const [assignee, setAssignee] = useState<number | null>(null)
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const me = Number(useAuthStore((s) => s.user?.id))

  const params = {
    mine: view === 'mine' ? 1 : undefined, overdue: view === 'late' ? 1 : undefined, made: view === 'made' ? 1 : undefined,
    open: status === 'open' ? 1 : undefined, status: status && status !== 'open' ? status : undefined,
    assignee_id: view === 'all' && assignee ? assignee : undefined, sort: 'due', page, per_page: 25,
  }
  const list = useQuery({ queryKey: ['tasks', view, status, assignee, page], queryFn: () => officeApi.tasks(params), enabled: layout === 'list' })
  const boardKey = ['task-board', 'all', view, assignee]
  const board = useQuery({ queryKey: boardKey, queryFn: () => officeApi.board({ mine: view === 'mine' ? 1 : undefined, overdue: view === 'late' ? 1 : undefined, made: view === 'made' ? 1 : undefined, assignee_id: view === 'all' && assignee ? assignee : undefined }), enabled: layout === 'board' })
  const rows = list.data?.data ?? []

  const columns: Column<Task>[] = [
    { key: 'title', header: 'Task', cell: (t) => (
      <div className="min-w-0">
        <p className={`font-medium ${t.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{t.title}</p>
        {t.project && <p className="flex items-center gap-1.5 text-xs text-gray-500"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.project.color }} aria-hidden />{t.project.name}</p>}
      </div>
    ) },
    { key: 'status', header: 'Stage', cell: (t) => <TaskStatusBadge status={t.status} /> },
    { key: 'priority', header: 'Priority', cell: (t) => <PriorityMark priority={t.priority} withLabel /> },
    { key: 'assignee', header: 'Who', cell: (t) => t.assignee ? <span className="flex items-center gap-2"><Avatar person={t.assignee} />{personName(t.assignee)}</span> : <span className="text-gray-400">Nobody yet</span> },
    { key: 'due', header: 'Due', cell: (t) => t.due_date ? <span className={t.is_late ? 'font-medium text-red-600' : ''}>{dueLabel(t.due_date)}</span> : <span className="text-gray-400">No date</span> },
    { key: 'meta', header: '', align: 'right', cell: (t) => (
      <span className="inline-flex items-center gap-2.5 text-xs text-gray-400">
        {t.checklist_count > 0 && <span className="inline-flex items-center gap-0.5"><CheckSquare className="h-3.5 w-3.5" aria-hidden />{t.checklist_done_count}/{t.checklist_count}</span>}
        {t.comments_count > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3.5 w-3.5" aria-hidden />{t.comments_count}</span>}
        {t.minutes_logged > 0 && <span className="inline-flex items-center gap-0.5"><Clock className="h-3.5 w-3.5" aria-hidden />{hours(t.minutes_logged)}</span>}
      </span>
    ) },
  ]

  const views: Array<readonly [View, string]> = [['mine', 'My tasks'], ['late', 'Late'], ['made', 'Given by me'], ...(can('manage', 'tasks') ? [['all', 'Everyone'] as const] : [])]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tasks</h1>
          <p className="text-sm text-gray-500">Everything on your plate, across all projects.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5" role="group" aria-label="Layout">
            <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')} className={`rounded-md p-1.5 ${layout === 'list' ? 'bg-gray-100 text-gray-900' : 'text-gray-500'}`} aria-label="List"><List className="h-4 w-4" /></button>
            <button type="button" aria-pressed={layout === 'board'} onClick={() => setLayout('board')} className={`rounded-md p-1.5 ${layout === 'board' ? 'bg-gray-100 text-gray-900' : 'text-gray-500'}`} aria-label="Board"><LayoutGrid className="h-4 w-4" /></button>
          </div>
          {can('create', 'tasks') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New task</Button>}
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs label="Which tasks" value={view} onChange={(v) => { setView(v); setPage(1) }} tabs={views} />
        <div className="flex gap-2">
          {view === 'all' && <div className="w-44"><PersonSelect value={assignee} onChange={(id) => { setAssignee(id); setPage(1) }} team={team} placeholder="Anyone" /></div>}
          {layout === 'list' && (
            <div className="w-40"><Select aria-label="Stage" value={status} onChange={(e) => { setStatus(e.target.value as TaskStatus | 'open' | ''); setPage(1) }}
                    options={[{ value: 'open', label: 'Not done' }, { value: '', label: 'All stages' }, ...taskColumns]} /></div>
          )}
        </div>
      </div>

      {layout === 'board' ? (
        board.isLoading ? <PageSpinner /> : board.error ? <ErrorState error={board.error} title="Could not load tasks." onRetry={() => board.refetch()} />
          : <TaskBoard tasks={board.data ?? []} queryKey={boardKey} editable={can('edit', 'tasks')} showProject />
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white">
          <Table columns={columns} data={rows} keyExtractor={(t) => t.id} loading={list.isLoading} error={list.error} onRetry={() => list.refetch()}
                 onRowClick={(t) => navigate(`/app/tasks/${t.id}`)} rowLabel={(t) => `Open ${t.title}`}
                 emptyMessage={view === 'late' ? 'Nothing is late. Nice.' : view === 'mine' ? 'No tasks for you right now.' : 'No tasks here.'} />
          {list.data && list.data.meta.last_page > 1 && <div className="border-t border-gray-100 px-4 py-3"><Pagination page={page} total={list.data.meta.total} perPage={list.data.meta.per_page} onChange={setPage} /></div>}
        </div>
      )}
      <TaskFormModal open={creating} onClose={() => setCreating(false)} pickProject initial={{ assignee_id: view === 'mine' ? me : null }} />
    </div>
  )
}

export function TaskDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const team = useTeam()
  const me = Number(useAuthStore((s) => s.user?.id))
  const fileInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [newItem, setNewItem] = useState('')
  const [comment, setComment] = useState('')
  const [time, setTime] = useState({ date: isoDate(new Date()), hours: '', minutes: '', note: '' })

  const { data: task, isLoading, error, refetch } = useQuery({ queryKey: ['task', id], queryFn: () => officeApi.task(id!) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['task', id] }); qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['task-board'] }) }
  const onErr = (e: unknown) => toast.error(getErrorMessage(e))

  const update = useMutation({ mutationFn: (body: Parameters<typeof officeApi.saveTask>[0]) => officeApi.saveTask(body, Number(id)), onSuccess: refresh, onError: onErr })
  const move = useMutation({ mutationFn: (s: TaskStatus) => officeApi.moveTask(Number(id), s), onSuccess: refresh, onError: onErr })
  const addItem = useMutation({ mutationFn: () => officeApi.addChecklist(Number(id), newItem), onSuccess: () => { setNewItem(''); refresh() }, onError: onErr })
  const tick = useMutation({ mutationFn: ({ item, done }: { item: number; done: boolean }) => officeApi.updateChecklist(Number(id), item, { done }), onSuccess: refresh, onError: onErr })
  const dropItem = useMutation({ mutationFn: (item: number) => officeApi.deleteChecklist(Number(id), item), onSuccess: refresh, onError: onErr })
  const say = useMutation({ mutationFn: () => officeApi.comment(Number(id), comment), onSuccess: () => { setComment(''); refresh() }, onError: onErr })
  const unsay = useMutation({ mutationFn: (c: number) => officeApi.deleteComment(Number(id), c), onSuccess: refresh, onError: onErr })
  const log = useMutation({
    mutationFn: () => officeApi.logTime(Number(id), { date: time.date, minutes: Number(time.hours || 0) * 60 + Number(time.minutes || 0), note: time.note || undefined }),
    onSuccess: () => { toast.success('Time logged.'); setTime({ ...time, hours: '', minutes: '', note: '' }); refresh() }, onError: onErr,
  })
  const unlog = useMutation({ mutationFn: (l: number) => officeApi.deleteTime(Number(id), l), onSuccess: refresh, onError: onErr })
  const upload = useMutation({ mutationFn: (f: File) => officeApi.attach(Number(id), f), onSuccess: () => { toast.success('File added.'); refresh() }, onError: onErr })
  const unfile = useMutation({ mutationFn: (d: number) => officeApi.deleteDocument(d), onSuccess: refresh, onError: onErr })
  const remove = useMutation({ mutationFn: () => officeApi.deleteTask(Number(id)), onSuccess: () => { toast.success('Task deleted.'); refresh(); navigate(-1) }, onError: onErr })

  if (isLoading) return <PageSpinner />
  if (error || !task) return <ErrorState error={error} title="Could not load this task." onRetry={() => refetch()} />
  const editable = can('edit', 'tasks')
  const logMinutes = Number(time.hours || 0) * 60 + Number(time.minutes || 0)

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {task.project ? <Link to={`/app/projects/${task.project.id}`} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> {task.project.name}</Link>
        : <Link to="/app/tasks" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Tasks</Link>}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={`text-2xl font-bold ${task.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{task.title}</h1>
          <p className="mt-1 text-sm text-gray-500">Added {timeAgo(task.created_at)}{task.creator ? ` by ${personName(task.creator)}` : ''}{task.completed_at ? ` · finished ${formatDate(task.completed_at)}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          {editable && task.status !== 'done' && <Button onClick={() => move.mutate('done')} loading={move.isPending}>Mark done</Button>}
          {editable && task.status === 'done' && <Button variant="secondary" onClick={() => move.mutate('todo')} loading={move.isPending}>Reopen</Button>}
          {editable && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>}
          {can('delete', 'tasks') && <Button variant="ghost" aria-label="Delete task" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)} />}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {task.description && <section className="rounded-xl border border-gray-200 bg-white p-4"><p className="whitespace-pre-line text-sm text-gray-700">{task.description}</p></section>}

          <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="cl-h">
            <h2 id="cl-h" className="flex items-center gap-2 font-semibold text-gray-900"><CheckSquare className="h-4 w-4 text-gray-400" aria-hidden /> Checklist
              {task.checklist_count > 0 && <span className="text-sm font-normal text-gray-500">{task.checklist_done_count} of {task.checklist_count}</span>}</h2>
            <ul className="mt-3 space-y-1">
              {(task.checklist ?? []).map((item) => (
                <li key={item.id} className="group flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-gray-50">
                  <input type="checkbox" id={`cl-${item.id}`} className="h-4 w-4 rounded border-gray-300 text-primary-600" checked={item.done} disabled={!editable}
                         onChange={(e) => tick.mutate({ item: item.id, done: e.target.checked })} />
                  <label htmlFor={`cl-${item.id}`} className={`flex-1 text-sm ${item.done ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{item.text}</label>
                  {editable && <button type="button" onClick={() => dropItem.mutate(item.id)} className="rounded p-1 text-gray-300 opacity-0 hover:text-red-600 group-hover:opacity-100 focus:opacity-100" aria-label={`Remove ${item.text}`}><X className="h-3.5 w-3.5" /></button>}
                </li>
              ))}
            </ul>
            {editable && (
              <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newItem.trim()) addItem.mutate() }}>
                <Input aria-label="New checklist step" placeholder="Add a step" value={newItem} onChange={(e) => setNewItem(e.target.value)} className="flex-1" />
                <Button type="submit" variant="secondary" disabled={!newItem.trim()} loading={addItem.isPending}>Add</Button>
              </form>
            )}
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="cm-h">
            <h2 id="cm-h" className="flex items-center gap-2 font-semibold text-gray-900"><MessageSquare className="h-4 w-4 text-gray-400" aria-hidden /> Comments</h2>
            <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) say.mutate() }}>
              <textarea aria-label="Write a comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ask a question or share an update"
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20" />
              <div className="flex justify-end"><Button type="submit" size="sm" disabled={!comment.trim()} loading={say.isPending}>Post comment</Button></div>
            </form>
            <ul className="mt-3 space-y-4">
              {(task.comments ?? []).length === 0 && <li className="text-sm text-gray-500">No comments yet.</li>}
              {(task.comments ?? []).map((c) => (
                <li key={c.id} className="flex gap-3">
                  <Avatar person={c.user} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm"><span className="font-medium text-gray-900">{personName(c.user) || 'Someone'}</span> <span className="text-xs text-gray-400">{timeAgo(c.created_at)}</span>
                      {(c.user_id === me || can('manage', 'tasks')) && <button type="button" onClick={() => unsay.mutate(c.id)} className="ml-2 text-xs text-gray-400 hover:text-red-600">Delete</button>}</p>
                    <p className="mt-0.5 whitespace-pre-line text-sm text-gray-700">{c.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="space-y-5">
          <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4" aria-label="Details">
            <Select label="Stage" value={task.status} disabled={!editable} onChange={(e) => move.mutate(e.target.value as TaskStatus)} options={taskColumns} />
            <PersonSelect label="Who does it" value={task.assignee_id} onChange={(a) => update.mutate({ assignee_id: a })} team={team} />
            <Select label="Priority" value={task.priority} disabled={!editable} onChange={(e) => update.mutate({ priority: e.target.value as TaskPriority })} options={priorities} />
            <Input label="Due" type="date" value={task.due_date ?? ''} disabled={!editable} onChange={(e) => update.mutate({ due_date: e.target.value || null })} />
            {task.is_late && <p className="text-xs font-medium text-red-600">This task is late.</p>}
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="tm-h">
            <h2 id="tm-h" className="flex items-center justify-between font-semibold text-gray-900">
              <span className="flex items-center gap-2"><Clock className="h-4 w-4 text-gray-400" aria-hidden /> Time</span>
              <span className="text-sm font-normal text-gray-500">{hours(task.minutes_logged)}{task.estimate_hours ? ` of ${Number(task.estimate_hours)}h` : ''}</span>
            </h2>
            {editable && (
              <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (logMinutes > 0) log.mutate() }}>
                <div className="grid grid-cols-3 gap-2">
                  <Input aria-label="Date" type="date" value={time.date} max={isoDate(new Date())} onChange={(e) => setTime({ ...time, date: e.target.value })} className="col-span-3" />
                  <Input aria-label="Hours" type="number" min="0" max="24" placeholder="Hours" value={time.hours} onChange={(e) => setTime({ ...time, hours: e.target.value })} />
                  <Input aria-label="Minutes" type="number" min="0" max="59" placeholder="Min" value={time.minutes} onChange={(e) => setTime({ ...time, minutes: e.target.value })} />
                  <Button type="submit" variant="secondary" disabled={logMinutes <= 0} loading={log.isPending}>Log</Button>
                </div>
                <Input aria-label="What did you do" placeholder="What did you do? (optional)" value={time.note} onChange={(e) => setTime({ ...time, note: e.target.value })} />
              </form>
            )}
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
              {(task.time_logs ?? []).map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0"><p className="text-gray-800">{personName(l.user)} <span className="text-gray-400">· {formatDate(l.date)}</span></p>{l.note && <p className="truncate text-xs text-gray-500">{l.note}</p>}</div>
                  <span className="flex items-center gap-2 tabular-nums text-gray-900">{hours(l.minutes)}
                    {(l.user_id === me || can('manage', 'tasks')) && <button type="button" onClick={() => unlog.mutate(l.id)} className="text-gray-300 hover:text-red-600" aria-label="Remove this time"><X className="h-3.5 w-3.5" /></button>}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="fl-h">
            <h2 id="fl-h" className="flex items-center justify-between font-semibold text-gray-900">
              <span className="flex items-center gap-2"><Paperclip className="h-4 w-4 text-gray-400" aria-hidden /> Files</span>
              {editable && <Button size="sm" variant="secondary" icon={<Upload className="h-3.5 w-3.5" />} loading={upload.isPending} onClick={() => fileInput.current?.click()}>Add</Button>}
            </h2>
            <input ref={fileInput} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = '' }} />
            <ul className="mt-3 space-y-1 text-sm">
              {(task.attachments ?? []).length === 0 && <li className="text-gray-500">No files yet.</li>}
              {(task.attachments ?? []).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 rounded-md px-1 py-1 hover:bg-gray-50">
                  <button type="button" className="flex min-w-0 items-center gap-2 text-left text-primary-700 hover:underline" onClick={() => downloadDocument(d).catch(onErr)}>
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{d.name}</span>
                  </button>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-gray-400">{fileSize(d.size)}
                    {(d.uploaded_by === me || can('manage', 'tasks')) && <button type="button" onClick={() => unfile.mutate(d.id)} className="hover:text-red-600" aria-label={`Remove ${d.name}`}><X className="h-3.5 w-3.5" /></button>}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <TaskFormModal open={editing} onClose={() => setEditing(false)} task={task} />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} title={`Delete "${task.title}"?`} confirmLabel="Delete task">
        Its checklist, comments, time and files go with it.
      </ConfirmDialog>
    </div>
  )
}

/** Hours logged per day for a week, by person and task. */
export function TimesheetPage() {
  const [params] = useSearchParams()
  const [weekStart, setWeekStart] = useState(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return isoDate(d) }), [weekStart])
  const project = params.get('project') ? Number(params.get('project')) : undefined
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['timesheet', days[0], project], queryFn: () => officeApi.timesheet({ from: days[0], to: days[6], project_id: project }),
  })
  const shift = (n: number) => { const d = new Date(weekStart); d.setDate(d.getDate() + n * 7); setWeekStart(d) }

  const rows = useMemo(() => {
    const map = new Map<string, { who: string; task: string; taskId: number; color?: string; per: Record<string, number>; total: number }>()
    for (const l of data?.logs ?? []) {
      const key = `${l.user_id}-${l.task?.id}`
      const row = map.get(key) ?? { who: personName(l.user), task: l.task?.title ?? 'Task', taskId: l.task?.id ?? 0, color: l.task?.project?.color, per: {}, total: 0 }
      row.per[l.date] = (row.per[l.date] ?? 0) + l.minutes; row.total += l.minutes
      map.set(key, row)
    }
    return [...map.values()].sort((a, b) => a.who.localeCompare(b.who))
  }, [data])
  const dayTotal = (d: string) => (data?.logs ?? []).filter((l) => l.date === d).reduce((s, l) => s + l.minutes, 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Timesheet</h1>
          <p className="text-sm text-gray-500">Hours logged on tasks{project ? ' for this project' : ''}. Log time from any task.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => shift(-1)}>Previous week</Button>
          <Button variant="secondary" onClick={() => shift(1)}>Next week</Button>
        </div>
      </div>
      {isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load the timesheet." onRetry={() => refetch()} /> : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Person and task</th>
                {days.map((d) => <th key={d} className="px-2 py-2.5 text-right font-medium">{new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</th>)}
                <th className="px-4 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-gray-500">No time logged this week.</td></tr>}
              {rows.map((r) => (
                <tr key={`${r.who}-${r.taskId}`}>
                  <td className="px-4 py-2.5"><p className="font-medium text-gray-900">{r.who}</p>
                    <Link to={`/app/tasks/${r.taskId}`} className="flex items-center gap-1.5 text-xs text-gray-500 hover:underline">{r.color && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />}{r.task}</Link></td>
                  {days.map((d) => <td key={d} className="px-2 py-2.5 text-right tabular-nums text-gray-700">{r.per[d] ? hours(r.per[d]) : ''}</td>)}
                  <td className="px-4 py-2.5 text-right font-medium tabular-nums text-gray-900">{hours(r.total)}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t border-gray-200 bg-gray-50 font-medium">
                <tr><td className="px-4 py-2.5 text-gray-700">Total</td>{days.map((d) => <td key={d} className="px-2 py-2.5 text-right tabular-nums">{dayTotal(d) ? hours(dayTotal(d)) : ''}</td>)}<td className="px-4 py-2.5 text-right tabular-nums">{hours(data!.total)}</td></tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  )
}
