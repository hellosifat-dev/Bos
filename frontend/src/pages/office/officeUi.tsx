import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { officeApi, personName, type AssetStatus, type Person, type ProjectStatus, type TaskPriority, type TaskStatus } from '@/api/office'
import { Badge } from '@/components/ui/Badge'
import { Select } from '@/components/ui/Select'

/** Everyone in the business, cached for pickers. */
export function useTeam() {
  return useQuery({ queryKey: ['team'], queryFn: () => officeApi.team(), staleTime: 5 * 60_000 }).data ?? []
}

export function PersonSelect({ label, value, onChange, placeholder = 'Nobody yet', team }: {
  label?: string; value: number | null | undefined; onChange: (id: number | null) => void; placeholder?: string; team: Person[]
}) {
  return (
    <Select label={label} aria-label={label ? undefined : 'Person'} value={value ? String(value) : ''} placeholder={placeholder}
            onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
            options={team.map((p) => ({ value: String(p.id), label: personName(p) }))} />
  )
}

/** Tick boxes for choosing several people. */
export function PeoplePicker({ label, value, onChange, team }: { label: string; value: number[]; onChange: (ids: number[]) => void; team: Person[] }) {
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium text-gray-700">{label}</legend>
      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-gray-200 p-2">
        {team.length === 0 && <span className="text-sm text-gray-400">No people yet.</span>}
        {team.map((p) => {
          const on = value.includes(p.id)
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => toggle(p.id)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${on ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
              {personName(p)}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function Avatar({ person, size = 'sm' }: { person?: Person | null; size?: 'sm' | 'md' }) {
  if (!person) return null
  const letters = `${person.first_name?.[0] ?? ''}${person.last_name?.[0] ?? ''}`.toUpperCase()
  return (
    <span title={personName(person)} aria-label={personName(person)}
          className={`inline-flex shrink-0 items-center justify-center rounded-full bg-primary-100 font-semibold text-primary-700 ${size === 'sm' ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs'}`}>
      {letters || '?'}
    </span>
  )
}

const priorityLook: Record<TaskPriority, { label: string; cls: string; icon: React.ElementType }> = {
  low:    { label: 'Low', cls: 'text-gray-500', icon: ArrowDown },
  normal: { label: 'Normal', cls: 'text-gray-500', icon: Minus },
  high:   { label: 'High', cls: 'text-amber-600', icon: ArrowUp },
  urgent: { label: 'Urgent', cls: 'text-red-600', icon: AlertTriangle },
}
export function PriorityMark({ priority, withLabel }: { priority: TaskPriority; withLabel?: boolean }) {
  const p = priorityLook[priority]
  const Icon = p.icon
  return <span className={`inline-flex items-center gap-1 text-xs font-medium ${p.cls}`} title={`${p.label} priority`}><Icon className="h-3.5 w-3.5" aria-hidden />{withLabel ? p.label : <span className="sr-only">{p.label} priority</span>}</span>
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const map: Record<TaskStatus, ['default' | 'info' | 'warning' | 'success', string]> = {
    todo: ['default', 'To do'], doing: ['info', 'In progress'], review: ['warning', 'Review'], done: ['success', 'Done'],
  }
  return <Badge variant={map[status][0]}>{map[status][1]}</Badge>
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const map: Record<ProjectStatus, ['default' | 'info' | 'warning' | 'success' | 'danger', string]> = {
    planning: ['default', 'Planning'], active: ['info', 'Active'], on_hold: ['warning', 'On hold'], done: ['success', 'Done'], cancelled: ['danger', 'Cancelled'],
  }
  return <Badge variant={map[status][0]}>{map[status][1]}</Badge>
}

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  const map: Record<AssetStatus, ['default' | 'info' | 'warning' | 'success' | 'danger', string]> = {
    in_store: ['success', 'In store'], assigned: ['info', 'With staff'], repair: ['warning', 'In repair'], retired: ['default', 'Retired'],
  }
  return <Badge variant={map[status][0]}>{map[status][1]}</Badge>
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-primary-600 transition-[width]" style={{ width: `${value}%`, ...(color ? { backgroundColor: color } : {}) }} />
    </div>
  )
}

export const today = () => new Date().toISOString().slice(0, 10)
export const dueLabel = (value?: string | null) => {
  if (!value) return ''
  const due = value.slice(0, 10)
  const t = today()
  if (due === t) return 'Today'
  const d = new Date(`${due}T00:00:00`)
  const diff = Math.round((d.getTime() - new Date(`${t}T00:00:00`).getTime()) / 86400000)
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
