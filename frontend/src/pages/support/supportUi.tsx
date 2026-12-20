import { AlertTriangle, ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { dueIn, type TicketPriority, type TicketStatus } from '@/api/support'
import { Badge } from '@/components/ui/Badge'

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const map: Record<TicketStatus, ['info' | 'warning' | 'success' | 'default', string]> = {
    open: ['info', 'Open'], pending: ['warning', 'Waiting'], resolved: ['success', 'Resolved'], closed: ['default', 'Closed'],
  }
  return <span className="whitespace-nowrap" title={status === 'pending' ? 'Waiting on the customer' : undefined}><Badge variant={map[status][0]}>{map[status][1]}</Badge></span>
}

const priorityLook: Record<TicketPriority, { label: string; cls: string; icon: React.ElementType }> = {
  low:    { label: 'Low', cls: 'text-gray-500', icon: ArrowDown },
  normal: { label: 'Normal', cls: 'text-gray-500', icon: Minus },
  high:   { label: 'High', cls: 'text-amber-600', icon: ArrowUp },
  urgent: { label: 'Urgent', cls: 'text-red-600', icon: AlertTriangle },
}
export function TicketPriorityMark({ priority }: { priority: TicketPriority }) {
  const p = priorityLook[priority]
  const Icon = p.icon
  return <span className={`inline-flex items-center gap-1 text-xs font-medium ${p.cls}`}><Icon className="h-3.5 w-3.5" aria-hidden />{p.label}</span>
}

/** "in 3h" / "2h late", coloured by how close it is. Finished tickets show nothing. */
export function AnswerBy({ dueAt, status }: { dueAt: string | null; status: TicketStatus }) {
  if (status === 'resolved' || status === 'closed') return <span className="text-gray-400">Done</span>
  const d = dueIn(dueAt)
  if (!d) return <span className="text-gray-400">No time set</span>
  const cls = d.late ? 'font-semibold text-red-600' : d.soon ? 'font-medium text-amber-600' : 'text-gray-700'
  return <span className={cls} title={new Date(dueAt!).toLocaleString()}>{d.text}</span>
}
