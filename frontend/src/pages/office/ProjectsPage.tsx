import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Clock, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react'
import { hours, officeApi, personName, projectStatuses, type Project, type ProjectStatus } from '@/api/office'
import type { Customer } from '@/api/sales'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { Avatar, PeoplePicker, PersonSelect, ProgressBar, ProjectStatusBadge, useTeam } from './officeUi'
import { TaskBoard } from './TaskBoard'

const COLORS = ['#2563eb', '#0d9488', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#9333ea', '#475569']

export function ProjectsPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [status, setStatus] = useState<ProjectStatus | ''>('active')
  const [creating, setCreating] = useState(false)
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['projects', status], queryFn: () => officeApi.projects({ status: status || undefined, per_page: 100 }),
  })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Projects</h1>
          <p className="text-sm text-gray-500">Each project has its own task board, team and hours.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="w-40"><Select aria-label="Show projects" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus | '')}
                  options={[{ value: '', label: 'All projects' }, ...projectStatuses]} /></div>
          {can('create', 'projects') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New project</Button>}
        </div>
      </div>

      {isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load projects." onRetry={() => refetch()} retrying={isFetching} /> : (
        data!.data.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
            <FolderKanban className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
            <p className="mt-3 font-medium text-gray-900">No projects here yet</p>
            <p className="mt-1 text-sm text-gray-500">Start one to plan the work, give out tasks and track hours.</p>
            {can('create', 'projects') && <Button className="mt-4" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New project</Button>}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data!.data.map((p) => (
              <button key={p.id} type="button" onClick={() => navigate(`/app/projects/${p.id}`)}
                      className="group flex flex-col rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-semibold text-gray-900">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
                      <span className="truncate group-hover:underline">{p.name}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">{[p.code, p.customer?.name].filter(Boolean).join(' for ') || 'Internal'}</p>
                  </div>
                  <ProjectStatusBadge status={p.status} />
                </div>
                <div className="mt-4 space-y-1.5">
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>{p.done_tasks_count} of {p.tasks_count} tasks done</span><span className="font-medium text-gray-700">{p.progress}%</span>
                  </div>
                  <ProgressBar value={p.progress} color={p.color} />
                </div>
                <div className="mt-4 flex items-center justify-between text-xs text-gray-500">
                  <div className="flex -space-x-1.5">{[p.manager, ...p.members.filter((m) => m.id !== p.manager_id)].filter(Boolean).slice(0, 5).map((m) => <span key={m!.id} className="rounded-full ring-2 ring-white"><Avatar person={m} /></span>)}</div>
                  <span className={p.late_tasks_count ? 'font-medium text-red-600' : ''}>
                    {p.late_tasks_count ? `${p.late_tasks_count} late` : p.due_date ? `Due ${formatDate(p.due_date)}` : hours(p.minutes_logged) + ' logged'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )
      )}
      <ProjectFormModal open={creating} onClose={() => setCreating(false)} onSaved={(p) => navigate(`/app/projects/${p.id}`)} />
    </div>
  )
}

export function ProjectDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const [tab, setTab] = useState<'board' | 'time' | 'about'>('board')
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const project = useQuery({ queryKey: ['project', id], queryFn: () => officeApi.project(id!) })
  const boardKey = ['task-board', 'project', id]
  const board = useQuery({ queryKey: boardKey, queryFn: () => officeApi.board({ project_id: id }) })
  const summary = useQuery({ queryKey: ['project', id, 'summary'], queryFn: () => officeApi.projectSummary(id!), enabled: tab === 'time' })
  const remove = useMutation({
    mutationFn: () => officeApi.deleteProject(Number(id)),
    onSuccess: () => { toast.success('Project deleted.'); qc.invalidateQueries({ queryKey: ['projects'] }); navigate('/app/projects') },
    onError: (e) => { toast.error(getErrorMessage(e)); setDeleting(false) },
  })

  if (project.isLoading) return <PageSpinner />
  if (project.error || !project.data) return <ErrorState error={project.error} title="Could not load this project." onRetry={() => project.refetch()} />
  const p = project.data

  return (
    <div className="space-y-5">
      <Link to="/app/projects" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" /> Projects</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-gray-900">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />{p.name}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
            <ProjectStatusBadge status={p.status} />
            {p.manager && <span>Run by {personName(p.manager)}</span>}
            {p.customer && <span>For <Link className="text-primary-700 hover:underline" to={`/app/customers/${p.customer.id}`}>{p.customer.name}</Link></span>}
            {p.due_date && <span>Due {formatDate(p.due_date)}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {can('edit', 'projects') && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>}
          {can('delete', 'projects') && <Button variant="ghost" aria-label="Delete project" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)} />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Progress" value={`${p.progress}%`} />
        <Stat label="Open tasks" value={String(p.tasks_count - p.done_tasks_count)} warn={p.late_tasks_count ? `${p.late_tasks_count} late` : undefined} />
        <Stat label="Hours logged" value={hours(p.minutes_logged)} />
        <Stat label="Budget" value={p.budget ? money(p.budget) : 'Not set'} />
      </div>

      <Tabs label="Project sections" value={tab} onChange={setTab} tabs={[['board', 'Task board'], ['time', 'Hours'], ['about', 'About']] as const} />

      {tab === 'board' && (board.isLoading ? <PageSpinner /> : board.error ? <ErrorState error={board.error} title="Could not load tasks." onRetry={() => board.refetch()} />
        : <TaskBoard tasks={board.data ?? []} queryKey={boardKey} editable={can('edit', 'tasks')} projectId={p.id} />)}

      {tab === 'time' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Clock className="h-4 w-4 text-gray-400" aria-hidden /> Hours by person</h2>
            {summary.isLoading ? <PageSpinner /> : (summary.data?.by_person.length ?? 0) === 0 ? <p className="mt-3 text-sm text-gray-500">No time logged yet. People log time on each task.</p> : (
              <ul className="mt-3 divide-y divide-gray-100">
                {summary.data!.by_person.map((r) => (
                  <li key={r.user?.id ?? 0} className="flex items-center justify-between py-2 text-sm">
                    <span className="flex items-center gap-2"><Avatar person={r.user} />{personName(r.user) || 'Former member'}</span>
                    <span className="font-medium tabular-nums text-gray-900">{hours(r.minutes)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Tasks by stage</h2>
            {summary.data && (
              <ul className="mt-3 space-y-2 text-sm">
                {Object.entries(summary.data.by_status).map(([k, n]) => (
                  <li key={k} className="flex items-center gap-3">
                    <span className="w-24 text-gray-600">{({ todo: 'To do', doing: 'In progress', review: 'Review', done: 'Done' } as Record<string, string>)[k]}</span>
                    <div className="flex-1"><ProgressBar value={p.tasks_count ? Math.round((100 * n) / p.tasks_count) : 0} color={p.color} /></div>
                    <span className="w-8 text-right tabular-nums text-gray-900">{n}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link to={`/app/timesheet?project=${p.id}`} className="mt-4 inline-block text-sm font-medium text-primary-700 hover:underline">Open the timesheet</Link>
          </div>
        </div>
      )}

      {tab === 'about' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-4 lg:col-span-2">
            <h2 className="font-semibold text-gray-900">Description</h2>
            <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{p.description || 'No description yet.'}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-gray-500">Starts</dt><dd className="text-gray-900">{p.start_date ? formatDate(p.start_date) : 'Not set'}</dd></div>
              <div><dt className="text-gray-500">Due</dt><dd className="text-gray-900">{p.due_date ? formatDate(p.due_date) : 'Not set'}</dd></div>
            </dl>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Team</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {p.manager && <li className="flex items-center gap-2"><Avatar person={p.manager} />{personName(p.manager)} <span className="text-xs text-gray-400">runs it</span></li>}
              {p.members.filter((m) => m.id !== p.manager_id).map((m) => <li key={m.id} className="flex items-center gap-2"><Avatar person={m} />{personName(m)}</li>)}
              {p.members.length === 0 && !p.manager && <li className="text-gray-500">Nobody yet.</li>}
            </ul>
          </div>
        </div>
      )}

      <ProjectFormModal open={editing} onClose={() => setEditing(false)} project={p} />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={() => remove.mutate()} loading={remove.isPending}
                     title={`Delete ${p.name}?`} confirmLabel="Delete project">
        Its finished tasks and logged hours go with it. A project with open tasks cannot be deleted.
      </ConfirmDialog>
    </div>
  )
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900">{value}</p>
      {warn && <p className="text-xs font-medium text-red-600">{warn}</p>}
    </div>
  )
}

function ProjectFormModal({ open, onClose, project, onSaved }: { open: boolean; onClose: () => void; project?: Project; onSaved?: (p: Project) => void }) {
  const qc = useQueryClient()
  const team = useTeam()
  const blank = { name: '', code: '', status: 'active' as ProjectStatus, start_date: '', due_date: '', budget: '', color: COLORS[0], description: '', manager_id: null as number | null, member_ids: [] as number[] }
  const [f, setF] = useState(blank)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) {
      setF(project ? { name: project.name, code: project.code ?? '', status: project.status, start_date: project.start_date ?? '', due_date: project.due_date ?? '',
        budget: project.budget ?? '', color: project.color, description: project.description ?? '', manager_id: project.manager_id ?? null, member_ids: project.member_ids } : blank)
      setCustomer(project?.customer ? ({ id: project.customer.id, name: project.customer.name } as Customer) : null)
    }
  }
  const save = useMutation({
    mutationFn: () => officeApi.saveProject({
      ...f, code: f.code || null, start_date: f.start_date || null, due_date: f.due_date || null, budget: f.budget || null,
      description: f.description || null, customer_id: customer ? Number(customer.id) : null,
    }, project?.id),
    onSuccess: (r) => {
      toast.success(project ? 'Project saved.' : 'Project started.')
      qc.invalidateQueries({ queryKey: ['projects'] }); qc.invalidateQueries({ queryKey: ['project'] }); onClose(); onSaved?.(r.data)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title={project ? 'Edit project' : 'New project'} size="xl"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{project ? 'Save project' : 'Start project'}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="Project name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. New branch in Uttara" autoFocus /></div>
        <Input label="Short code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="e.g. UTT" maxLength={20} />
        <Select label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ProjectStatus })} options={projectStatuses} />
        <div className="sm:col-span-2">
          <AsyncCombobox<Customer> label="For a customer" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={setCustomer} getLabel={(c) => c.name} nullLabel="Internal project" />
        </div>
        <PersonSelect label="Run by" value={f.manager_id} onChange={(id) => setF({ ...f, manager_id: id })} team={team} placeholder="Me" />
        <Input label="Budget" type="number" min="0" step="0.01" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} />
        <Input label="Starts" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        <Input label="Due" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
        <div className="sm:col-span-2"><PeoplePicker label="Team members" value={f.member_ids} onChange={(ids) => setF({ ...f, member_ids: ids })} team={team} /></div>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 block text-sm font-medium text-gray-700">Colour</legend>
          <div className="flex gap-2">
            {COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={f.color === c} onClick={() => setF({ ...f, color: c })}
                      className={`h-7 w-7 rounded-full ring-offset-2 ${f.color === c ? 'ring-2 ring-gray-900' : ''}`} style={{ backgroundColor: c }} />
            ))}
          </div>
        </fieldset>
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-gray-700" htmlFor="proj-desc">Description</label>
          <textarea id="proj-desc" rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                    value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
      </div>
    </Modal>
  )
}
