import apiClient from './client'
import type { ApiResponse, BusinessType } from '@/types'

export interface AppInfo {
  key: string
  label: string
  group: string
  icon: string
  href: string
  description: string
  modules: string[]
  enabled: boolean
  /** On by default for the business's types. */
  suggested: boolean
}

export interface AppsState {
  apps: AppInfo[]
  business_types: BusinessType[]
  types: { key: BusinessType; label: string }[]
  /** The owner picked the apps by hand (otherwise they follow the business types). */
  customised: boolean
}

export interface AppNotification {
  id: string
  title: string
  body: string | null
  link: string | null
  kind: 'info' | 'approval' | 'success' | 'warning'
  read_at: string | null
  created_at: string
}

export interface ApprovalItem {
  key: string
  type: 'leave' | 'expense' | 'payroll' | string
  label: string
  id: number
  title: string
  detail: string
  amount: number | null
  date: string
  /** API paths (relative to /api/v1) that decide the item. */
  approve: string
  reject: string | null
  link: string
}

export interface SearchHit {
  type: string
  title: string
  subtitle: string | null
  link: string
}

export const appsApi = {
  get:    () => apiClient.get<ApiResponse<AppsState>>('/apps').then((r) => r.data.data),
  update: (apps: string[], reset = false) => apiClient.put<ApiResponse<AppsState>>('/apps', { apps, reset }).then((r) => r.data.data),
}

export const notificationsApi = {
  list:    () => apiClient.get<{ data: AppNotification[]; meta: { unread: number } }>('/notifications').then((r) => r.data),
  read:    (id: string) => apiClient.post(`/notifications/${id}/read`),
  readAll: () => apiClient.post('/notifications/read-all'),
}

export const approvalsApi = {
  list:   () => apiClient.get<{ data: ApprovalItem[] }>('/approvals').then((r) => r.data.data),
  decide: (path: string) => apiClient.post(`/${path}`),
}

export const searchApi = {
  query: (q: string) => apiClient.get<{ data: SearchHit[] }>('/search', { params: { q } }).then((r) => r.data.data),
}
