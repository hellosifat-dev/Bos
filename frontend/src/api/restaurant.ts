import apiClient from './client'
import type { Person } from './crm'
import type { Order } from './sales'

export { personName } from './crm'

/* ---------- Restaurant ---------- */

export interface DiningTable { id: number; name: string; area: string | null; seats: number; position: number; active: boolean; branch_id: number | null }
export type DishStatus = 'new' | 'sent' | 'preparing' | 'ready' | 'served' | 'void'
export interface AddOn { name: string; price: number | string }

export interface TabTotals { subtotal: number; tax: number; paid: number; due: number; unsent: number; ready: number }
export interface TabBrief extends TabTotals {
  id: number; number: string; status: 'open' | 'closed' | 'cancelled'; guests: number; label: string | null; table_id: number | null
  opened_at: string; closed_at: string | null; name: string; waiter: Person | null; items: number
}
export interface TabItem {
  id: number; product_id: number; name: string; quantity: string; unit_price: string; options: AddOn[] | null; note: string | null
  status: DishStatus; order_id: number | null; sent_at: string | null; ready_at: string | null; served_at: string | null
  product?: { id: number; tax_rate: string; options: AddOn[] | null }
}
export interface Tab {
  id: number; number: string; status: 'open' | 'closed' | 'cancelled'; guests: number; label: string | null; notes: string | null
  table_id: number | null; table: DiningTable | null; customer_id: number | null; customer: { id: number; name: string; phone?: string; loyalty_points?: string } | null
  waiter_id: number | null; waiter: Person | null; opened_at: string; closed_at: string | null; name: string
  items: TabItem[]; totals: TabTotals
}
export interface Floor {
  tables: Array<DiningTable & { tab: TabBrief | null }>
  takeaway: TabBrief[]
  today: { closed: number; guests: number }
}
export interface KitchenTicket {
  tab_id: number; number: string; name: string; guests: number; sent_at: string
  items: Array<Pick<TabItem, 'id' | 'name' | 'quantity' | 'options' | 'note' | 'status' | 'sent_at' | 'ready_at'>>
}
export interface DishInput { product_id: number; quantity: number; options?: string[]; note?: string }
export interface Payment { amount: number; method: string; reference?: string }
export interface PayInput {
  item_ids?: number[]; customer_id?: number | null; discount?: number; coupon_code?: string; loyalty_points?: number
  payments?: Payment[]; method?: string; tendered?: number
}

const get = <T,>(url: string, params?: object) => apiClient.get(url, { params }).then((r) => r.data.data as T)
const post = <T,>(url: string, body?: object) => apiClient.post(url, body).then((r) => r.data as { data: T; message: string })
const put = <T,>(url: string, body?: object) => apiClient.put(url, body).then((r) => r.data as { data: T; message: string })

export const restaurantApi = {
  floor: () => get<Floor>('/floor'),
  tables: () => get<DiningTable[]>('/dining-tables', { all: 1 }),
  saveTable: (body: Partial<DiningTable>, id?: number) => (id ? put<DiningTable>(`/dining-tables/${id}`, body) : post<DiningTable>('/dining-tables', body)),
  deleteTable: (id: number) => apiClient.delete(`/dining-tables/${id}`),
  open: (body: { table_id?: number | null; guests?: number; label?: string; customer_id?: number | null }) => post<Tab>('/tabs', body),
  tab: (id: string | number) => get<Tab>(`/tabs/${id}`),
  updateTab: (id: number, body: Partial<Pick<Tab, 'guests' | 'label' | 'customer_id' | 'waiter_id' | 'notes'>>) => put<Tab>(`/tabs/${id}`, body),
  addItems: (id: number, items: DishInput[], send = false) => post<Tab>(`/tabs/${id}/items`, { items, send }),
  removeItem: (id: number, item: number) => apiClient.delete(`/tabs/${id}/items/${item}`).then((r) => r.data as { data: Tab }),
  send: (id: number) => post<Tab>(`/tabs/${id}/send`),
  dish: (item: number, status: DishStatus) => put<TabItem>(`/tab-items/${item}/status`, { status }),
  pay: (id: number, body: PayInput) => apiClient.post(`/tabs/${id}/pay`, body).then((r) => r.data as { data: { order: Order; tab: Tab }; message: string; change: number }),
  move: (id: number, table_id: number) => post<Tab>(`/tabs/${id}/move`, { table_id }),
  cancel: (id: number) => post<Tab>(`/tabs/${id}/cancel`),
  history: (date?: string) => get<TabBrief[]>('/tabs/history', { date }),
  kitchen: () => get<KitchenTicket[]>('/kitchen'),
}

export const dishStatusLabel: Record<DishStatus, string> = {
  new: 'Not sent', sent: 'Waiting', preparing: 'Cooking', ready: 'Ready', served: 'Served', void: 'Voided',
}

export const lineTotal = (i: Pick<TabItem, 'quantity' | 'unit_price'>) => Number(i.quantity) * Number(i.unit_price)

/** "12 min" since a time; used for how long guests or the kitchen have been waiting. */
export function minutesSince(iso: string | null | undefined, now = Date.now()): number {
  return iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : 0
}

/* ---------- Appointments ---------- */

export type AppointmentStatus = 'booked' | 'confirmed' | 'arrived' | 'completed' | 'no_show' | 'cancelled'
export interface Appointment {
  id: number; customer_id: number | null; customer: { id: number; name: string; phone?: string } | null
  contact_name: string | null; contact_phone: string | null; staff_id: number | null; staff: Person | null
  product_id: number; service: { id: number; name: string; sell_price: string; duration_minutes: number | null } | null
  starts_at: string; ends_at: string; status: AppointmentStatus; price: string; notes: string | null; order_id: number | null
}
export interface AppointmentDay {
  date: string; opens: string; closes: string; staff: Person[]; appointments: Appointment[]
  summary: { bookings: number; completed: number; no_show: number; expected: number }
}
export interface BookingSettings { opens: string; closes: string; staff_ids: number[]; picked: boolean }
export interface AppointmentInput {
  product_id?: number; staff_id?: number | null; starts_at?: string; ends_at?: string; customer_id?: number | null
  contact_name?: string; contact_phone?: string; price?: number; notes?: string; status?: AppointmentStatus
}

export const appointmentStatuses: Array<{ value: AppointmentStatus; label: string }> = [
  { value: 'booked', label: 'Booked' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'arrived', label: 'Arrived' },
  { value: 'completed', label: 'Paid' }, { value: 'no_show', label: 'No-show' }, { value: 'cancelled', label: 'Cancelled' },
]

export const appointmentsApi = {
  day: (date: string) => get<AppointmentDay>('/appointments/day', { date }),
  create: (body: AppointmentInput) => post<Appointment>('/appointments', body),
  update: (id: number, body: AppointmentInput) => put<Appointment>(`/appointments/${id}`, body),
  remove: (id: number) => apiClient.delete(`/appointments/${id}`),
  checkout: (id: number, body: { price?: number; discount?: number; items?: Array<{ product_id: number; quantity: number }>; payments?: Payment[]; method?: string }) =>
    post<{ order: Order; appointment: Appointment }>(`/appointments/${id}/checkout`, body),
  settings: () => get<BookingSettings>('/appointments/settings'),
  saveSettings: (body: Omit<BookingSettings, 'picked'>) => put<BookingSettings>('/appointments/settings', body),
}
