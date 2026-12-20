import apiClient from './client'
import type { Paged, Person } from './crm'

export { personName } from './crm'
export type { Person } from './crm'

// ── Projects and tasks ────────────────────────────────────────────────
export type ProjectStatus = 'planning' | 'active' | 'on_hold' | 'done' | 'cancelled'
export interface Project {
  id: number; name: string; code?: string | null; status: ProjectStatus; color: string; description?: string | null
  start_date?: string | null; due_date?: string | null; budget?: string | null
  customer_id?: number | null; customer?: { id: number; name: string } | null
  manager_id?: number | null; manager?: Person | null; members: Person[]; member_ids: number[]
  tasks_count: number; done_tasks_count: number; late_tasks_count: number; progress: number; minutes_logged: number
}
export const projectStatuses: Array<{ value: ProjectStatus; label: string }> = [
  { value: 'planning', label: 'Planning' }, { value: 'active', label: 'Active' }, { value: 'on_hold', label: 'On hold' },
  { value: 'done', label: 'Done' }, { value: 'cancelled', label: 'Cancelled' },
]

export type TaskStatus = 'todo' | 'doing' | 'review' | 'done'
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent'
export const taskColumns: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'To do' }, { value: 'doing', label: 'In progress' }, { value: 'review', label: 'Review' }, { value: 'done', label: 'Done' },
]
export const priorities: Array<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' },
]
export interface ChecklistItem { id: number; text: string; done: boolean; position: number }
export interface TaskComment { id: number; body: string; created_at: string; user_id: number | null; user?: Person | null }
export interface TimeLog { id: number; date: string; minutes: number; note?: string | null; user_id: number; user?: Person | null; task?: { id: number; title: string; project?: { id: number; name: string; color: string } | null } }
export interface DocumentFile { id: number; name: string; mime?: string | null; size: number; created_at: string; uploaded_by: number | null; uploader?: Person | null; folder?: { id: number; name: string } | null; folder_id?: number | null }
export interface Task {
  id: number; title: string; description?: string | null; status: TaskStatus; priority: TaskPriority
  project_id?: number | null; project?: { id: number; name: string; color: string } | null
  assignee_id?: number | null; assignee?: Person | null; due_date?: string | null; estimate_hours?: string | null
  position: number; completed_at?: string | null; created_by?: number | null; created_at: string
  checklist_count: number; checklist_done_count: number; comments_count: number; attachments_count: number
  minutes_logged: number; is_late: boolean
  checklist?: ChecklistItem[]; comments?: TaskComment[]; time_logs?: TimeLog[]; attachments?: DocumentFile[]; creator?: Person | null
}
export interface TaskInput {
  title?: string; description?: string | null; status?: TaskStatus; priority?: TaskPriority; project_id?: number | null
  assignee_id?: number | null; due_date?: string | null; estimate_hours?: number | null; checklist?: string[]
}

// ── Notices ───────────────────────────────────────────────────────────
export interface Notice {
  id: number; title: string; body: string; audience: 'all' | 'department' | 'branch'; pinned: boolean; expires_at?: string | null
  department_id?: number | null; department?: { id: number; name: string } | null; branch_id?: number | null; branch?: { id: number; name: string } | null
  author?: Person | null; created_by?: number | null; created_at: string; reads_count: number; read_by_me: boolean
}

// ── Calendar ──────────────────────────────────────────────────────────
export type CalendarItem =
  | { type: 'event'; id: number; title: string; kind: 'meeting' | 'event' | 'reminder'; start: string; end: string; all_day: boolean; location?: string | null; description?: string | null
      project?: { id: number; name: string } | null; created_by: number | null; creator?: Person | null; attendees: Array<Person & { response: 'pending' | 'yes' | 'no' }>; my_response?: 'pending' | 'yes' | 'no' | null }
  | { type: 'holiday'; id: number; title: string; start: string; end: string; all_day: true }
  | { type: 'leave'; id: number; title: string; leave_type: string; start: string; end: string; all_day: true }
  | { type: 'task'; id: number; title: string; priority: TaskPriority; project?: { id: number; name: string; color: string } | null; start: string; end: string; all_day: true }
export interface EventInput {
  title: string; description?: string; kind: 'meeting' | 'event' | 'reminder'; starts_at: string; ends_at: string; all_day: boolean
  location?: string; attendee_ids: number[]
}
export interface Holiday { id: number; name: string; date: string }

// ── Assets ────────────────────────────────────────────────────────────
export type AssetStatus = 'in_store' | 'assigned' | 'repair' | 'retired'
export interface Asset {
  id: number; tag: string; name: string; category?: string | null; serial_number?: string | null; location?: string | null
  branch_id?: number | null; branch?: { id: number; name: string } | null; purchase_date: string; cost: string; salvage_value: string
  useful_life_months: number; accumulated_depreciation: string; last_depreciated_period?: string | null; capitalized: boolean
  status: AssetStatus; employee_id?: number | null; employee?: { id: number; name: string; employee_code: string } | null
  retired_at?: string | null; notes?: string | null; book_value: number; monthly_depreciation: number
  assignments?: Array<{ id: number; assigned_at: string; returned_at?: string | null; condition_out?: string | null; condition_in?: string | null; employee?: { id: number; name: string; employee_code: string } | null }>
  maintenance?: Array<{ id: number; date: string; description: string; vendor?: string | null; cost: string }>
}
export interface AssetStats {
  count: number; assigned: number; in_repair: number; cost: number; book_value: number; monthly: number; categories: string[]
  last_run?: { period: string; total: string; assets_count: number } | null
}
export interface DepreciationPreview { period: string; total: number; lines: Array<{ asset: { id: number; tag: string; name: string; category?: string | null; book_value: number }; amount: number }> }

// ── Documents ─────────────────────────────────────────────────────────
export interface Folder { id: number; name: string; parent_id?: number | null; roles?: string[] | null; documents_count: number; created_by?: number | null }

// ── Shifts ────────────────────────────────────────────────────────────
export interface Shift { id: number; name: string; start_time: string; end_time: string; break_minutes: number; color: string }
export interface Roster {
  days: string[]; shifts: Shift[]; holidays: Array<{ name: string; date: string }>
  employees: Array<{ id: number; name: string; employee_code: string; department?: { id: number; name: string } | null }>
  assignments: Array<{ employee_id: number; shift_id: number; date: string }>
}

// ── My work ───────────────────────────────────────────────────────────
export interface MyOverview {
  employee: { id: number; name: string; employee_code: string; department?: { name: string } | null; designation?: { name: string } | null; branch?: { name: string } | null } | null
  tasks: Task[]; task_counts: { open: number; late: number; due_today: number }
  shifts: Array<{ id: number; date: string; shift: Shift }>
  meetings: Array<{ id: number; title: string; kind: string; starts_at: string; ends_at: string; all_day: boolean; location?: string | null }>
  notices: Array<{ id: number; title: string; pinned: boolean; created_at: string }>
  leave: Array<{ id: number; type: string; start_date: string; end_date: string; days: string; status: string }>
  leave_taken: number
  assets: Array<{ id: number; tag: string; name: string; category?: string | null; serial_number?: string | null }>
}
export interface MyPayslip {
  id: number; basic: string; allowances: string; bonus: string; commission: string; deductions: string; absence_deduction: string
  gross: string; net: string; working_days: string; present_days: string; run: { id: number; period: string; status: string; paid_at?: string | null }
}

const get = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data.data as T)
const paged = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data as Paged<T>)
const post = <T,>(url: string, body?: object) => apiClient.post(url, body).then((r) => r.data as { data: T; message: string })
const put = <T,>(url: string, body?: object) => apiClient.put(url, body).then((r) => r.data as { data: T; message: string })

export const officeApi = {
  team: (search?: string) => get<Person[]>('/team', { search: search || undefined }),

  projects: (params: object) => paged<Project>('/projects', params),
  project: (id: string | number) => get<Project>(`/projects/${id}`),
  projectSummary: (id: string | number) => get<{ by_person: Array<{ user: Person | null; minutes: number }>; by_status: Record<TaskStatus, number> }>(`/projects/${id}/summary`),
  saveProject: (body: object, id?: number) => (id ? put<Project>(`/projects/${id}`, body) : post<Project>('/projects', body)),
  deleteProject: (id: number) => apiClient.delete(`/projects/${id}`),

  board: (params: object) => get<Task[]>('/tasks', { ...params, board: 1 }),
  tasks: (params: object) => paged<Task>('/tasks', params),
  task: (id: string | number) => get<Task>(`/tasks/${id}`),
  saveTask: (body: TaskInput, id?: number) => (id ? put<Task>(`/tasks/${id}`, body) : post<Task>('/tasks', body)),
  deleteTask: (id: number) => apiClient.delete(`/tasks/${id}`),
  moveTask: (id: number, status: TaskStatus, position?: number) => post<Task>(`/tasks/${id}/move`, { status, position }),
  addChecklist: (id: number, text: string) => post<ChecklistItem>(`/tasks/${id}/checklist`, { text }),
  updateChecklist: (id: number, itemId: number, body: { done?: boolean; text?: string }) => put<ChecklistItem>(`/tasks/${id}/checklist/${itemId}`, body),
  deleteChecklist: (id: number, itemId: number) => apiClient.delete(`/tasks/${id}/checklist/${itemId}`),
  comment: (id: number, body: string) => post<TaskComment>(`/tasks/${id}/comments`, { body }),
  deleteComment: (id: number, commentId: number) => apiClient.delete(`/tasks/${id}/comments/${commentId}`),
  logTime: (id: number, body: { date: string; minutes: number; note?: string }) => post<TimeLog>(`/tasks/${id}/time`, body),
  deleteTime: (id: number, logId: number) => apiClient.delete(`/tasks/${id}/time/${logId}`),
  attach: (id: number, file: File) => {
    const form = new FormData(); form.append('file', file)
    return apiClient.post(`/tasks/${id}/attachments`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data as { data: DocumentFile })
  },
  timesheet: (params: { from: string; to: string; project_id?: number }) => get<{ logs: TimeLog[]; total: number }>('/tasks/timesheet', params),

  notices: (params: object) => paged<Notice>('/notices', params),
  notice: (id: string | number) => get<Notice>(`/notices/${id}`),
  saveNotice: (body: object, id?: number) => (id ? put<Notice>(`/notices/${id}`, body) : post<Notice>('/notices', body)),
  deleteNotice: (id: number) => apiClient.delete(`/notices/${id}`),
  noticeReads: (id: number) => get<{ read: Array<{ user_id: number; read_at: string; user?: Person | null }>; not_read: Array<{ id: number; name: string }> }>(`/notices/${id}/reads`),
  unreadNotices: () => get<{ count: number }>('/notices/unread-count'),

  calendar: (from: string, to: string) => get<CalendarItem[]>('/calendar', { from, to }),
  saveEvent: (body: EventInput, id?: number) => (id ? put(`/events/${id}`, body) : post('/events', body)),
  deleteEvent: (id: number) => apiClient.delete(`/events/${id}`),
  respond: (id: number, response: 'yes' | 'no') => post(`/events/${id}/respond`, { response }),
  holidays: (year?: number) => apiClient.get('/holidays', { params: { all: 1, year } }).then((r) => r.data.data as Holiday[]),
  saveHoliday: (body: { name: string; date: string }, id?: number) => (id ? put<Holiday>(`/holidays/${id}`, body) : post<Holiday>('/holidays', body)),
  deleteHoliday: (id: number) => apiClient.delete(`/holidays/${id}`),

  assets: (params: object) => paged<Asset>('/assets', params),
  saveAsset: (body: object, id?: number) => (id ? put<Asset>(`/assets/${id}`, body) : post<Asset>('/assets', body)),
  assetStats: () => get<AssetStats>('/assets/stats'),
  asset: (id: string | number) => get<Asset>(`/assets/${id}`),
  assignAsset: (id: number, body: { employee_id: number; date: string; condition?: string }) => post<Asset>(`/assets/${id}/assign`, body),
  returnAsset: (id: number, body: { date: string; condition?: string; status: 'in_store' | 'repair' }) => post<Asset>(`/assets/${id}/return`, body),
  repairAsset: (id: number, body: { date: string; description: string; vendor?: string; cost?: number; paid_from: string; back_in_store: boolean }) => post<Asset>(`/assets/${id}/maintenance`, body),
  retireAsset: (id: number, date: string) => post<Asset>(`/assets/${id}/retire`, { date }),
  depreciationPreview: (period: string) => get<DepreciationPreview>('/assets/depreciation/preview', { period }),
  depreciationRuns: () => get<Array<{ id: number; period: string; total: string; assets_count: number; created_at: string }>>('/assets/depreciation'),
  runDepreciation: (period: string) => post('/assets/depreciation', { period }),

  folders: () => get<Folder[]>('/document-folders'),
  saveFolder: (body: { name: string; roles?: string[] | null }, id?: number) => (id ? put<Folder>(`/document-folders/${id}`, body) : post<Folder>('/document-folders', body)),
  deleteFolder: (id: number) => apiClient.delete(`/document-folders/${id}`),
  documents: (params: object) => paged<DocumentFile>('/documents', params),
  upload: (file: File, folderId?: number | null) => {
    const form = new FormData(); form.append('file', file); if (folderId) form.append('folder_id', String(folderId))
    return apiClient.post('/documents', form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data as { data: DocumentFile })
  },
  deleteDocument: (id: number) => apiClient.delete(`/documents/${id}`),

  shifts: () => apiClient.get('/shifts', { params: { all: 1 } }).then((r) => r.data.data as Shift[]),
  saveShift: (body: object, id?: number) => (id ? put<Shift>(`/shifts/${id}`, body) : post<Shift>('/shifts', body)),
  deleteShift: (id: number) => apiClient.delete(`/shifts/${id}`),
  roster: (params: { from: string; to: string; department_id?: string }) => get<Roster>('/roster', params),
  saveRoster: (cells: Array<{ employee_id: number; date: string; shift_id: number | null }>) => put('/roster', { cells }),
  copyWeek: (from: string) => post('/roster/copy-week', { from }),

  me: () => get<MyOverview>('/me/overview'),
  myPayslips: () => get<MyPayslip[]>('/me/payslips'),
}

/** Download a stored file through the API (it needs the auth headers). */
export async function downloadDocument(doc: { id: number; name: string }) {
  const res = await apiClient.get(`/documents/${doc.id}/download`, { responseType: 'blob' })
  const href = URL.createObjectURL(res.data as Blob)
  const a = document.createElement('a')
  a.href = href; a.download = doc.name; a.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

export const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60); const m = minutes % 60
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`
}
export const fileSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`)
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
