import apiClient from './client'
import type { Order } from './sales'

export interface Paged<T> { data: T[]; meta: { current_page: number; last_page: number; per_page: number; total: number } }
export interface Person { id: number; first_name: string; last_name: string }
export const personName = (p?: Person | null) => (p ? `${p.first_name} ${p.last_name}`.trim() : '')

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'lost' | 'converted'
export interface Lead {
  id: number; name: string; company?: string; email?: string; phone?: string; source?: string; status: LeadStatus
  estimated_value?: string | null; owner_id?: number; owner?: Person | null; customer_id?: number | null; customer?: { id: number; name: string } | null; notes?: string
}
export const leadSources = [
  { value: 'walk_in', label: 'Walk-in' }, { value: 'phone', label: 'Phone call' }, { value: 'website', label: 'Website' },
  { value: 'facebook', label: 'Facebook' }, { value: 'referral', label: 'Referral' }, { value: 'event', label: 'Event' }, { value: 'other', label: 'Other' },
]

export interface Stage { id: number; name: string; kind: 'open' | 'won' | 'lost'; probability: number; position?: number }
export interface Deal {
  id: number; title: string; value: string; status: 'open' | 'won' | 'lost'; expected_close?: string | null; lost_reason?: string | null
  stage_id: number; stage?: Stage; customer_id?: number | null; customer?: { id: number; name: string; phone?: string } | null
  owner_id?: number | null; owner?: Person | null; notes?: string; closed_at?: string | null
  activities?: Activity[]; quotations?: Array<{ id: number; number: string; status: QuoteStatus; total: string; quote_date: string }>
  lead?: { id: number; name: string; source?: string } | null
}
export interface Board { stages: Array<Stage & { value: number; deals: Deal[] }>; open_value: number; weighted_value: number }

export type ActivityType = 'call' | 'meeting' | 'email' | 'task' | 'note'
export interface Activity {
  id: number; type: ActivityType; title: string; notes?: string; due_at?: string | null; done_at?: string | null
  assigned_to?: number | null; assignee?: Person | null; subject_kind?: 'lead' | 'deal' | 'customer' | null; subject_id?: number | null; subject_name?: string | null
}
export const activityTypes = [
  { value: 'call', label: 'Call' }, { value: 'meeting', label: 'Meeting' }, { value: 'email', label: 'Email' },
  { value: 'task', label: 'Task' }, { value: 'note', label: 'Note' },
]

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'converted'
export interface QuoteItem { id: number; product_id: number; name: string; sku?: string; quantity: string; unit_price: string; discount: string; tax_rate: string; tax_amount: string; line_total: string }
export interface Quotation {
  id: number; number: string; status: QuoteStatus; expired: boolean; quote_date: string; valid_until?: string | null
  subtotal: string; discount_total: string; tax_total: string; total: string; discount: string; notes?: string; terms?: string
  customer_id: number; customer?: { id: number; name: string; phone?: string; email?: string; address?: string }
  deal_id?: number | null; deal?: { id: number; title: string } | null; order?: { id: number; number: string; status: string } | null
  items?: QuoteItem[]; creator?: Person | null
}
export interface QuoteInput {
  customer_id: number; deal_id?: number | null; quote_date?: string; valid_until?: string; discount?: number; notes?: string; terms?: string
  items: Array<{ product_id: number; quantity: number; unit_price?: number; discount?: number }>
}

export interface StatementLine { date: string; kind: 'sale' | 'payment' | 'refund'; order_id: number; description: string; due_date?: string | null; debit: number; credit: number; balance: number }
export interface CustomerFull {
  id: number; name: string; email?: string; phone?: string; address?: string; tax_number?: string; status: string; notes?: string
  customer_group?: string | null; credit_limit?: string | null; payment_terms_days: number; loyalty_points: string; birthday?: string | null
  orders_count?: number; total_spent?: string | null; balance_due?: number
}
export interface Statement {
  customer: CustomerFull; lines: StatementLine[]; balance: number; overdue: number; available_credit: number | null
  open_invoices: Array<{ id: number; number: string; due_date?: string | null; total: number; balance_due: number }>
}
export interface Aging { current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number }

const get = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data.data as T)
const paged = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data as Paged<T>)
const post = <T,>(url: string, body?: object) => apiClient.post(url, body).then((r) => r.data as { data: T; message: string })

export const crmApi = {
  board: (mine?: boolean) => get<Board>('/deals/board', { mine: mine ? 1 : undefined }),
  deal: (id: string | number) => get<Deal>(`/deals/${id}`),
  createDeal: (body: Partial<Deal>) => post<Deal>('/deals', body),
  updateDeal: (id: number, body: Partial<Deal>) => apiClient.put(`/deals/${id}`, body).then((r) => r.data),
  moveDeal: (id: number, stage_id: number, lost_reason?: string) => post<Deal>(`/deals/${id}/move`, { stage_id, lost_reason }),
  convertLead: (id: number, body: { create_deal: boolean; deal?: { title?: string; value?: number } }) =>
    post<{ customer: { id: number; name: string }; deal: Deal | null }>(`/leads/${id}/convert`, body),
  activities: (params: object) => paged<Activity>('/activities', params),
  createActivity: (body: object) => post<Activity>('/activities', body),
  completeActivity: (id: number, undo = false) => post<Activity>(`/activities/${id}/complete`, { undo }),
  quotations: (params: object) => paged<Quotation>('/quotations', params),
  quotation: (id: string | number) => get<Quotation>(`/quotations/${id}`),
  createQuote: (body: QuoteInput) => post<Quotation>('/quotations', body),
  updateQuote: (id: number, body: Partial<QuoteInput>) => apiClient.put(`/quotations/${id}`, body).then((r) => r.data as { data: Quotation }),
  setQuoteStatus: (id: number, status: 'sent' | 'accepted' | 'declined') => post<Quotation>(`/quotations/${id}/${status}`),
  convertQuote: (id: number, complete: boolean) => post<Order>(`/quotations/${id}/convert`, { complete }),
  deleteQuote: (id: number) => apiClient.delete(`/quotations/${id}`),
  statement: (id: string | number) => get<Statement>(`/customers/${id}/statement`),
  receivables: () => get<{ rows: Array<Aging & { customer_id: number | null; customer: string; phone?: string; credit_limit?: string | null; invoices: number }>; totals: Aging }>('/reports/receivables'),
  report: (params: { from: string; to: string }) => get<{
    pipeline: Array<{ id: number; name: string; probability: number; deals_count: number; value: string | null }>
    won: { count: number; value: number }; lost: { count: number; value: number }; win_rate: number | null
    lost_reasons: Record<string, number>; leads: { total: number; converted: number; by_source: Record<string, number> }
    quotations: { sent: number; converted: number; value_converted: number }
  }>('/reports/crm', params),
}

// ---------------------------------------------------------------- marketing

export interface Coupon {
  id: number; code: string; description?: string; type: 'percent' | 'fixed'; value: string; min_order: string; max_discount?: string | null
  max_uses?: number | null; used_count: number; starts_at?: string | null; ends_at?: string | null; status: 'active' | 'inactive'
}
export interface SegmentFilters {
  group?: string; min_spent?: number | string; max_spent?: number | string; min_orders?: number | string
  bought_within_days?: number | string; not_bought_days?: number | string; min_points?: number | string
  has_phone?: boolean; has_email?: boolean; owes?: boolean
}
export interface Segment { id: number; name: string; description?: string; filters: SegmentFilters; customers_count: number }
export interface Campaign {
  id: number; name: string; channel: 'sms' | 'email' | 'social' | 'other'; segment_id?: number | null; coupon_id?: number | null
  message?: string; status: 'draft' | 'sent'; audience: number; audience_count: number; sent_at?: string | null
  segment?: { id: number; name: string } | null; coupon?: { id: number; code: string; used_count: number } | null
}
export interface LoyaltySettings { enabled: boolean; spend_per_point: number; point_value: number; min_redeem: number }
export interface LoyaltyTx { id: number; type: 'earn' | 'redeem' | 'reverse' | 'adjust'; points: string; note?: string; created_at: string; customer?: { id: number; name: string }; order?: { id: number; number: string } | null }

export const marketingApi = {
  checkCoupon: (code: string, amount: number) => post<{ code: string; description?: string; discount: number }>('/coupons/check', { code, amount }),
  previewSegment: (filters: SegmentFilters) => post<{ count: number; sample: Array<{ id: number; name: string; phone?: string }> }>('/segments/preview', { filters }),
  sendCampaign: (id: number) => post<Campaign>(`/campaigns/${id}/send`),
  loyalty: () => get<{ settings: LoyaltySettings; outstanding: number; liability: number; earned_30d: number; redeemed_30d: number
    top: Array<{ id: number; name: string; phone?: string; loyalty_points: string }>; recent: LoyaltyTx[] }>('/loyalty'),
  saveLoyalty: (s: LoyaltySettings) => apiClient.put('/loyalty/settings', s).then((r) => r.data),
  adjustPoints: (customer_id: number, points: number, note: string) => post<LoyaltyTx>('/loyalty/adjust', { customer_id, points, note }),
  history: (customerId: number | string) => get<{ points: number; transactions: LoyaltyTx[] }>(`/loyalty/customers/${customerId}`),
  commission: (params: { from: string; to: string }) => get<{
    rows: Array<{ employee: { id: number; name: string; employee_code: string }; sales: number; earned: number; pending: number; in_payroll: number }>
    totals: { sales: number; earned: number; pending: number }
  }>('/commission/summary', params),
}

/** Download a CSV the API streams (the auth header has to come along, so no plain link). */
export async function downloadCsv(url: string, filename: string) {
  const res = await apiClient.get(url, { responseType: 'blob' })
  const href = URL.createObjectURL(res.data as Blob)
  const a = document.createElement('a')
  a.href = href; a.download = filename; a.click()
  URL.revokeObjectURL(href)
}
