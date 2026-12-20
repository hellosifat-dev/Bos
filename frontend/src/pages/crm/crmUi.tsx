import { Badge } from '@/components/ui/Badge'
import type { ActivityType, LeadStatus, QuoteStatus } from '@/api/crm'
import { CalendarClock, Mail, MessageSquare, Phone, Users } from 'lucide-react'

type V = 'default' | 'success' | 'danger' | 'warning' | 'info'
const leadV: Record<LeadStatus, V> = { new: 'info', contacted: 'warning', qualified: 'success', lost: 'default', converted: 'success' }
const leadL: Record<LeadStatus, string> = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', lost: 'Lost', converted: 'Customer now' }
export const LeadStatusBadge = ({ status }: { status: LeadStatus }) => <Badge variant={leadV[status]}>{leadL[status]}</Badge>

const quoteV: Record<QuoteStatus, V> = { draft: 'default', sent: 'info', accepted: 'success', declined: 'danger', converted: 'success' }
const quoteL: Record<QuoteStatus, string> = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined', converted: 'Ordered' }
export const QuoteStatusBadge = ({ status, expired }: { status: QuoteStatus; expired?: boolean }) =>
  expired ? <Badge variant="warning">Expired</Badge> : <Badge variant={quoteV[status]}>{quoteL[status]}</Badge>

const icons: Record<ActivityType, React.ElementType> = { call: Phone, meeting: Users, email: Mail, task: CalendarClock, note: MessageSquare }
export const ActivityIcon = ({ type }: { type: ActivityType }) => {
  const Icon = icons[type] ?? CalendarClock
  return <Icon className="h-4 w-4 text-gray-400" aria-hidden="true" />
}

export const whenLabel = (iso?: string | null) => {
  if (!iso) return 'No due date'
  const d = new Date(iso)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const day = new Date(d); day.setHours(0, 0, 0, 0)
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (diff === 0) return `Today, ${time}`
  if (diff === 1) return `Tomorrow, ${time}`
  if (diff === -1) return `Yesterday, ${time}`
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + `, ${time}`
}

export const isLate = (a: { due_at?: string | null; done_at?: string | null }) => !a.done_at && !!a.due_at && new Date(a.due_at) < new Date()
