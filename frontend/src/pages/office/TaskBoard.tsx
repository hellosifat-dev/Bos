import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { CheckSquare, MessageSquare, Paperclip, Plus } from 'lucide-react'
import { officeApi, priorities, taskColumns, type Task, type TaskInput, type TaskStatus } from '@/api/office'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { getErrorMessage } from '@/utils/format'
import { Avatar, PersonSelect, PriorityMark, dueLabel, useTeam } from './officeUi'

/** Kanban of tasks: drag a card, or use its menu, to move it. */
export function TaskBoard({ tasks, queryKey, editable, projectId, showProject }: {
  tasks: Task[]; queryKey: unknown[]; editable: boolean; projectId?: number; showProject?: boolean
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [dragged, setDragged] = useState<Task | null>(null)
  const [over, setOver] = useState<TaskStatus | null>(null)
  const [adding, setAdding] = useState<TaskStatus | null>(null)

  const move = useMutation({
    mutationFn: ({ task, status, position }: { task: Task; status: TaskStatus; position?: number }) => officeApi.moveTask(task.id, status, position),
    onMutate: async ({ task, status }) => {
      await qc.cancelQueries({ queryKey })
      const prev = qc.getQueryData<Task[]>(queryKey)
      if (prev) qc.setQueryData<Task[]>(queryKey, prev.map((t) => (t.id === task.id ? { ...t, status } : t)))
      return { prev }
    },
    onError: (e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev); toast.error(getErrorMessage(e)) },
    onSettled: () => { qc.invalidateQueries({ queryKey: [queryKey[0]] }); qc.invalidateQueries({ queryKey: ['project'] }) },
  })

  const drop = (status: TaskStatus) => {
    if (dragged && dragged.status !== status) move.mutate({ task: dragged, status })
    setDragged(null); setOver(null)
  }

  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[960px] grid-cols-4 gap-3">
          {taskColumns.map((col) => {
            const list = tasks.filter((t) => t.status === col.value)
            return (
              <section key={col.value} aria-label={col.label}
                       onDragOver={(e) => { if (editable && dragged) { e.preventDefault(); setOver(col.value) } }}
                       onDragLeave={() => setOver(null)}
                       onDrop={() => drop(col.value)}
                       className={`flex flex-col rounded-xl border bg-gray-50 transition-colors ${over === col.value ? 'border-primary-400 bg-primary-50/50' : 'border-gray-200'}`}>
                <header className="flex items-center justify-between px-3 pb-2 pt-3">
                  <h2 className="text-sm font-semibold text-gray-800">{col.label} <span className="font-normal text-gray-400">{list.length}</span></h2>
                  {editable && col.value !== 'done' && (
                    <button type="button" onClick={() => setAdding(col.value)} className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700" aria-label={`Add a task to ${col.label}`}>
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </header>
                <div className="flex min-h-32 flex-1 flex-col gap-2 px-2 pb-3">
                  {list.length === 0 && <p className="px-2 py-6 text-center text-xs text-gray-400">{col.value === 'done' ? 'Finished tasks land here.' : 'Nothing here.'}</p>}
                  {list.map((task) => (
                    <article key={task.id} draggable={editable} onDragStart={() => setDragged(task)} onDragEnd={() => { setDragged(null); setOver(null) }}
                             className={`rounded-lg border bg-white p-3 shadow-sm ${task.is_late ? 'border-red-200' : 'border-gray-200'} ${editable ? 'cursor-grab active:cursor-grabbing' : ''} ${dragged?.id === task.id ? 'opacity-50' : ''}`}>
                      {showProject && task.project && (
                        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-gray-500">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: task.project.color }} aria-hidden />{task.project.name}
                        </p>
                      )}
                      <button type="button" className="block w-full text-left" onClick={() => navigate(`/app/tasks/${task.id}`)}>
                        <p className={`text-sm font-medium hover:underline ${task.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{task.title}</p>
                      </button>
                      <div className="mt-2 flex items-center gap-2.5 text-xs text-gray-500">
                        <PriorityMark priority={task.priority} />
                        {task.due_date && <span className={task.is_late ? 'font-medium text-red-600' : ''}>{dueLabel(task.due_date)}</span>}
                        {task.checklist_count > 0 && <span className="inline-flex items-center gap-0.5" title="Checklist"><CheckSquare className="h-3.5 w-3.5" aria-hidden />{task.checklist_done_count}/{task.checklist_count}</span>}
                        {task.comments_count > 0 && <span className="inline-flex items-center gap-0.5" title="Comments"><MessageSquare className="h-3.5 w-3.5" aria-hidden />{task.comments_count}</span>}
                        {task.attachments_count > 0 && <span className="inline-flex items-center gap-0.5" title="Files"><Paperclip className="h-3.5 w-3.5" aria-hidden />{task.attachments_count}</span>}
                        <span className="ml-auto"><Avatar person={task.assignee} /></span>
                      </div>
                      {editable && (
                        <Select aria-label={`Move ${task.title}`} className="mt-2" value={task.status}
                                onChange={(e) => move.mutate({ task, status: e.target.value as TaskStatus })}
                                options={taskColumns.map((c) => ({ value: c.value, label: c.value === task.status ? c.label : `Move to ${c.label}` }))} />
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
      <TaskFormModal open={!!adding} onClose={() => setAdding(null)} initial={{ status: adding ?? 'todo', project_id: projectId ?? null }} />
    </>
  )
}

/** Create or edit a task. */
export function TaskFormModal({ open, onClose, task, initial, onSaved, pickProject }: {
  open: boolean; onClose: () => void; task?: Task | null; initial?: TaskInput; onSaved?: (t: Task) => void; pickProject?: boolean
}) {
  const qc = useQueryClient()
  const team = useTeam()
  const projects = useQuery({ queryKey: ['projects', 'pick'], queryFn: () => officeApi.projects({ per_page: 100, status: 'active' }), enabled: open && !!pickProject }).data?.data ?? []
  const [form, setForm] = useState<TaskInput>({})
  const [checklist, setChecklist] = useState('')
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    // Reset the form each time the modal opens.
    setLastOpen(open)
    if (open) {
      setForm(task ? { title: task.title, description: task.description ?? '', priority: task.priority, assignee_id: task.assignee_id ?? null, due_date: task.due_date ?? '', estimate_hours: task.estimate_hours ? Number(task.estimate_hours) : null }
        : { title: '', priority: 'normal', status: 'todo', ...initial })
      setChecklist('')
    }
  }
  const set = (patch: Partial<TaskInput>) => setForm((f) => ({ ...f, ...patch }))

  const save = useMutation({
    mutationFn: () => officeApi.saveTask({
      ...form, due_date: form.due_date || null, description: form.description || null,
      ...(task ? {} : { checklist: checklist.split('\n').map((l) => l.trim()).filter(Boolean) }),
    }, task?.id),
    onSuccess: (r) => {
      toast.success(task ? 'Task saved.' : 'Task added.')
      qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['task-board'] }); qc.invalidateQueries({ queryKey: ['task'] }); qc.invalidateQueries({ queryKey: ['project'] })
      onSaved?.(r.data); onClose()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  return (
    <Modal open={open} onClose={onClose} title={task ? 'Edit task' : 'New task'} size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!form.title?.trim()} loading={save.isPending} onClick={() => save.mutate()}>{task ? 'Save task' : 'Add task'}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="What needs doing? *" value={form.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Send the March VAT return" autoFocus /></div>
        {pickProject && (
          <div className="sm:col-span-2">
            <Select label="Project" value={form.project_id ? String(form.project_id) : ''} placeholder="No project"
                    onChange={(e) => set({ project_id: e.target.value ? Number(e.target.value) : null })}
                    options={projects.map((p) => ({ value: String(p.id), label: p.name }))} />
          </div>
        )}
        <PersonSelect label="Who does it" value={form.assignee_id} onChange={(id) => set({ assignee_id: id })} team={team} />
        <Input label="Due" type="date" value={form.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value })} />
        <Select label="Priority" value={form.priority ?? 'normal'} onChange={(e) => set({ priority: e.target.value as TaskInput['priority'] })} options={priorities} />
        <Input label="Estimate (hours)" type="number" min="0" step="0.5" value={form.estimate_hours ?? ''} onChange={(e) => set({ estimate_hours: e.target.value ? Number(e.target.value) : null })} />
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="task-desc">Details</label>
          <textarea id="task-desc" rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                    value={form.description ?? ''} onChange={(e) => set({ description: e.target.value })} />
        </div>
        {!task && (
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="task-list">Checklist <span className="font-normal text-gray-400">(one step per line)</span></label>
            <textarea id="task-list" rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                      value={checklist} onChange={(e) => setChecklist(e.target.value)} placeholder={'Collect receipts\nFill the form\nSubmit online'} />
          </div>
        )}
      </div>
    </Modal>
  )
}
