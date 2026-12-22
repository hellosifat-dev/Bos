import apiClient from './client'
import type { Paged, Person } from './crm'

export { personName } from './crm'

/* ---------- Production ---------- */

export interface ProductBrief { id: number; name: string; sku?: string | null; cost_price?: string; sell_price?: string }
export interface BomLine { id?: number; product_id: number; quantity: string; note: string | null; product?: ProductBrief }
export interface BomCost { materials: number; extra: number; batch: number; per_unit: number; sell_price: number; margin: number | null }
export interface Bom {
  id: number; product_id: number; name: string; output_quantity: string; extra_cost: string; notes: string | null; active: boolean
  product?: ProductBrief; lines: BomLine[]; lines_count?: number; cost: BomCost
}
export interface BomInput {
  product_id: number; name: string; output_quantity: number; extra_cost: number; notes?: string | null; active?: boolean
  lines: Array<{ product_id: number; quantity: number; note?: string | null }>
}

export type RunStatus = 'draft' | 'in_progress' | 'completed' | 'cancelled'
export const runStatus: Record<RunStatus, { label: string; variant: 'default' | 'info' | 'success' | 'danger' }> = {
  draft: { label: 'Planned', variant: 'default' },
  in_progress: { label: 'In production', variant: 'info' },
  completed: { label: 'Done', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
}
export interface RunLine { id: number; product_id: number; quantity: string; used_quantity: string | null; unit_cost: string; product?: ProductBrief }
export interface Shortage { product_id: number; name: string; needed: number; available: number; short: number }
export interface ProductionRun {
  id: number; number: string; status: RunStatus; bom_id: number | null; product_id: number; warehouse_id: number
  quantity: string; produced_quantity: string | null; planned_for: string | null; extra_cost: string; material_cost: string; unit_cost: string
  notes: string | null; started_at: string | null; completed_at: string | null; created_at: string; assigned_to: number | null
  product?: ProductBrief; warehouse?: { id: number; name: string }; bom?: { id: number; name: string; output_quantity: string } | null
  assignee?: Person | null; lines?: RunLine[]; shortages?: Shortage[]
}
export interface RunSummary { draft: number; in_progress: number; done_month: number; value_month: number }
export interface RunInput {
  bom_id?: number | null; product_id?: number | null; warehouse_id: number; quantity: number
  planned_for?: string | null; extra_cost?: number | null; assigned_to?: number | null; notes?: string | null
  lines?: Array<{ product_id: number; quantity: number }>
}
export interface CompleteInput { produced_quantity: number; extra_cost?: number; lines: Array<{ id: number; used_quantity: number }> }

export const productionApi = {
  boms: (params?: Record<string, unknown>) => apiClient.get('/boms', { params: { all: 1, ...params } }).then((r) => r.data.data as Bom[]),
  saveBom: (input: BomInput, id?: number) =>
    (id ? apiClient.put(`/boms/${id}`, input) : apiClient.post('/boms', input)).then((r) => r.data.data as Bom),
  deleteBom: (id: number) => apiClient.delete(`/boms/${id}`),
  runs: (params?: Record<string, unknown>) =>
    apiClient.get('/production', { params }).then((r) => r.data as Paged<ProductionRun> & { summary: RunSummary }),
  run: (id: number | string) => apiClient.get(`/production/${id}`).then((r) => r.data.data as ProductionRun),
  plan: (input: RunInput) => apiClient.post('/production', input).then((r) => r.data.data as ProductionRun),
  update: (id: number, input: Partial<RunInput>) => apiClient.put(`/production/${id}`, input).then((r) => r.data.data as ProductionRun),
  start: (id: number) => apiClient.post(`/production/${id}/start`).then((r) => r.data.data as ProductionRun),
  complete: (id: number, input: CompleteInput) => apiClient.post(`/production/${id}/complete`, input).then((r) => r.data as { message: string; data: ProductionRun }),
  cancel: (id: number) => apiClient.post(`/production/${id}/cancel`).then((r) => r.data.data as ProductionRun),
}

/* ---------- Price lists ---------- */

export interface PriceListItem { id?: number; product_id: number; min_quantity: string; price: string; product?: ProductBrief }
export interface PriceList {
  id: number; name: string; customer_group: string | null; discount_percent: string; active: boolean; notes: string | null
  items: PriceListItem[]; items_count?: number; customers_count?: number
}
export interface PriceListInput {
  name: string; customer_group: string | null; discount_percent: number; active: boolean; notes?: string | null
  items: Array<{ product_id: number; min_quantity: number; price: number }>
}
/** The prices one customer gets, as the till and order form use them. */
export interface CustomerPrices {
  id: number; name: string; discount_percent: number
  items: Array<{ product_id: number; min_quantity: number; price: number }>
}

export const priceListApi = {
  list: () => apiClient.get('/price-lists', { params: { all: 1 } }).then((r) => r.data.data as PriceList[]),
  save: (input: PriceListInput, id?: number) =>
    (id ? apiClient.put(`/price-lists/${id}`, input) : apiClient.post('/price-lists', input)).then((r) => r.data.data as PriceList),
  remove: (id: number) => apiClient.delete(`/price-lists/${id}`),
  groups: () => apiClient.get('/price-lists/groups').then((r) => r.data.data as Array<{ customer_group: string; customers: number }>),
  forCustomer: (customerId: number | string) => apiClient.get(`/customers/${customerId}/prices`).then((r) => r.data.data as CustomerPrices | null),
}

/** Same rule as the server: the highest quantity break reached, else the list discount, else the normal price. */
export function listPrice(prices: CustomerPrices | null | undefined, productId: number, normal: number, quantity: number): { price: number; special: boolean } {
  if (!prices) return { price: normal, special: false }
  const tier = prices.items
    .filter((i) => i.product_id === productId && i.min_quantity <= quantity + 0.0005)
    .sort((a, b) => b.min_quantity - a.min_quantity)[0]
  if (tier) return { price: tier.price, special: tier.price !== normal }
  if (prices.discount_percent > 0) return { price: Math.round(normal * (1 - prices.discount_percent / 100) * 100) / 100, special: true }
  return { price: normal, special: false }
}

/* ---------- Deliveries ---------- */

export type DeliveryStatus = 'pending' | 'packed' | 'dispatched' | 'delivered' | 'failed' | 'cancelled'
export const deliveryStatus: Record<DeliveryStatus, { label: string; variant: 'default' | 'info' | 'success' | 'danger' | 'warning' | 'purple' }> = {
  pending: { label: 'To pack', variant: 'default' },
  packed: { label: 'Packed', variant: 'purple' },
  dispatched: { label: 'On the road', variant: 'info' },
  delivered: { label: 'Delivered', variant: 'success' },
  failed: { label: 'Not delivered', variant: 'warning' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
}
export interface Delivery {
  id: number; number: string; status: DeliveryStatus; order_id: number | null; customer_id: number | null
  contact_name: string | null; phone: string | null; address: string; area: string | null
  driver_id: number | null; vehicle: string | null; scheduled_for: string | null
  cod_amount: string; collected_amount: string | null; received_by: string | null; failure_reason: string | null; notes: string | null
  packed_at: string | null; dispatched_at: string | null; delivered_at: string | null; created_at: string
  order?: { id: number; number: string; total: string; paid_total: string; balance_due: number; payment_status: string } | null
  customer?: { id: number; name: string; phone: string | null } | null
  driver?: (Person & { phone?: string | null }) | null
}
/** Cash still to take at the door. The order may have been paid or returned since the delivery was made. */
export const toCollect = (d: Delivery) => Math.min(Number(d.cod_amount), Number(d.order?.balance_due ?? 0))
export interface Recipient { id: number; name: string; phone: string | null; address: string | null }
export interface DeliveryOrder { id: number; number: string; total: string; balance_due: number; customer: Recipient | null }
export interface DeliverySummary {
  to_pack: number; on_the_road: number; delivered_today: number; failed: number; cash_to_collect: number; cash_today: number; today: string
}
export interface DeliveryInput {
  order_id?: number | null; customer_id?: number | null; contact_name?: string | null; phone?: string | null; address?: string | null
  area?: string | null; driver_id?: number | null; vehicle?: string | null; scheduled_for?: string | null; cod_amount?: number | null; notes?: string | null
}
export interface StatusInput {
  status: DeliveryStatus; driver_id?: number | null; vehicle?: string | null; collected_amount?: number; method?: string
  received_by?: string | null; failure_reason?: string | null; scheduled_for?: string | null; notes?: string | null
}

export const deliveryApi = {
  list: (params?: Record<string, unknown>) =>
    apiClient.get('/deliveries', { params }).then((r) => r.data as Paged<Delivery> & { summary: DeliverySummary }),
  /** Every open delivery: the API gives 100 at a time, and the board must not hide the oldest ones. */
  open: async () => {
    const first = await deliveryApi.list({ open: 1, per_page: 100 })
    for (let page = 2; page <= first.meta.last_page; page++) {
      const seen = new Set(first.data.map((d) => d.id))
      first.data.push(...(await deliveryApi.list({ open: 1, per_page: 100, page })).data.filter((d) => !seen.has(d.id)))
    }
    return first
  },
  create: (input: DeliveryInput) => apiClient.post('/deliveries', input).then((r) => r.data.data as Delivery),
  update: (id: number, input: DeliveryInput) => apiClient.put(`/deliveries/${id}`, input).then((r) => r.data.data as Delivery),
  status: (id: number, input: StatusInput) => apiClient.post(`/deliveries/${id}/status`, input).then((r) => r.data as { message: string; data: Delivery }),
  remove: (id: number) => apiClient.delete(`/deliveries/${id}`),
}
