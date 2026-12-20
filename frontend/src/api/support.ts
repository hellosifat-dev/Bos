import apiClient from './client'
import type { Paged, Person } from './crm'

export { personName } from './crm'

export type TicketStatus = 'open' | 'pending' | 'resolved' | 'closed'
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent'
export type TicketChannel = 'phone' | 'email' | 'walk_in' | 'chat' | 'social' | 'web' | 'internal'
export type TicketView = 'mine' | 'unassigned' | 'open' | 'overdue' | 'done' | 'all'

export const ticketStatuses: Array<{ value: TicketStatus; label: string }> = [
  { value: 'open', label: 'Open' }, { value: 'pending', label: 'Waiting on customer' },
  { value: 'resolved', label: 'Resolved' }, { value: 'closed', label: 'Closed' },
]
export const ticketPriorities: Array<{ value: TicketPriority; label: string }> = [
  { value: 'urgent', label: 'Urgent' }, { value: 'high', label: 'High' }, { value: 'normal', label: 'Normal' }, { value: 'low', label: 'Low' },
]
export const ticketChannels: Array<{ value: TicketChannel; label: string }> = [
  { value: 'phone', label: 'Phone call' }, { value: 'walk_in', label: 'Walk-in' }, { value: 'email', label: 'Email' },
  { value: 'chat', label: 'Chat / WhatsApp' }, { value: 'social', label: 'Facebook / social' }, { value: 'web', label: 'Website' },
]
export const channelLabel = (c: TicketChannel) => (c === 'internal' ? 'Staff request' : ticketChannels.find((x) => x.value === c)?.label ?? c)

export interface TicketCategory {
  id: number; name: string; internal: boolean; sla_hours: number | null; position: number
  default_assignee_id: number | null; default_assignee?: Person | null
}

export interface Ticket {
  id: number; number: string; kind: 'customer' | 'internal'; subject: string; description?: string | null
  status: TicketStatus; priority: TicketPriority; channel: TicketChannel
  category_id: number | null; category?: { id: number; name: string } | null
  customer_id: number | null; customer?: { id: number; name: string; phone?: string | null } | null
  order_id: number | null; order?: { id: number; number: string } | null
  branch_id: number | null
  contact_name?: string | null; contact_phone?: string | null; contact_email?: string | null
  requester_id: number | null; requester?: Person | null
  assignee_id: number | null; assignee?: Person | null
  due_at: string | null; first_response_at: string | null; resolved_at: string | null; closed_at: string | null
  last_activity_at: string | null; created_at: string
  replies_count?: number; is_overdue?: boolean
}

export interface TicketMessage {
  id: number; kind: 'reply' | 'note' | 'event'; body: string; created_at: string; user_id: number | null; user?: Person | null
}

export interface TicketDetail extends Ticket {
  messages: TicketMessage[]
  creator?: Person | null
  branch?: { id: number; name: string } | null
  customer_tickets: Array<{ id: number; number: string; subject: string; status: TicketStatus; created_at: string }>
}

export interface SupportSummary {
  open: number; pending: number; unassigned: number; overdue: number; due_today: number; mine: number
  created_7d: number; resolved_7d: number
  first_response_mins: number | null; resolution_mins: number | null; on_time_rate: number | null
  by_agent: Array<{ user: Person | null; open: number; overdue: number; resolved: number }>
  by_category: Array<{ name: string; open: number }>
  by_priority: Record<TicketPriority, number>
}

export interface SupportSettings { sla_hours: Record<TicketPriority, number>; categories: TicketCategory[] }

export type TicketInput = Partial<Pick<Ticket, 'subject' | 'description' | 'priority' | 'channel' | 'category_id' | 'customer_id' | 'order_id'
  | 'contact_name' | 'contact_phone' | 'contact_email' | 'assignee_id' | 'requester_id' | 'status' | 'branch_id'>> & { kind?: 'customer' | 'internal' }

const get = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data.data as T)
const post = <T,>(url: string, body?: object) => apiClient.post(url, body).then((r) => r.data as { data: T; message: string })
const put = <T,>(url: string, body?: object) => apiClient.put(url, body).then((r) => r.data as { data: T; message: string })

export const supportApi = {
  tickets: (params: object) => apiClient.get('/tickets', { params }).then((r) => r.data as Paged<Ticket>),
  ticket: (id: string | number) => get<TicketDetail>(`/tickets/${id}`),
  open: (body: TicketInput) => post<Ticket>('/tickets', body),
  update: (id: number, body: TicketInput) => put<Ticket>(`/tickets/${id}`, body),
  remove: (id: number) => apiClient.delete(`/tickets/${id}`),
  message: (id: number, body: string, note: boolean) => post<TicketMessage>(`/tickets/${id}/messages`, { body, note }),
  summary: () => get<SupportSummary>('/support/summary'),
  settings: () => get<SupportSettings>('/support/settings'),
  saveSla: (sla_hours: Record<TicketPriority, number>) => put<{ sla_hours: Record<TicketPriority, number> }>('/support/settings', { sla_hours }),
  categories: () => get<TicketCategory[]>('/ticket-categories', { all: 1 }),
  saveCategory: (body: Partial<TicketCategory>, id?: number) => (id ? put<TicketCategory>(`/ticket-categories/${id}`, body) : post<TicketCategory>('/ticket-categories', body)),
  deleteCategory: (id: number) => apiClient.delete(`/ticket-categories/${id}`),

  // Staff members' own requests
  myRequests: () => get<Ticket[]>('/me/requests'),
  myRequest: (id: string | number) => get<Ticket & { messages: TicketMessage[] }>(`/me/requests/${id}`),
  myCategories: () => get<Array<{ id: number; name: string }>>('/me/requests/categories'),
  raise: (body: { subject: string; description?: string; priority?: TicketPriority; category_id?: number | null }) => post<Ticket>('/me/requests', body),
  replyToMine: (id: number, body: string) => post<TicketMessage>(`/me/requests/${id}/replies`, { body }),
}

/** "in 3h", "2d late": how long until (or since) a ticket's answer-by time. */
export function dueIn(dueAt: string | null, now = Date.now()): { text: string; late: boolean; soon: boolean } | null {
  if (!dueAt) return null
  const mins = Math.round((new Date(dueAt).getTime() - now) / 60000)
  const span = (m: number) => (m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`)
  if (mins < 0) return { text: `${span(-mins)} late`, late: true, soon: false }
  return { text: `in ${span(mins)}`, late: false, soon: mins <= 120 }
}

/** 95 → "1h 35m" */
export const minutesLabel = (m: number | null) => (m === null ? '—' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`)
