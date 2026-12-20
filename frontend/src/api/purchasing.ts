import apiClient from './client'

export interface Supplier {
  id: number; name: string; code?: string; contact_person?: string; email?: string; phone?: string; address?: string
  tax_number?: string; payment_terms_days: number; status: string; notes?: string
  balance_due?: number; open_orders_count?: number
}

export type PoStatus = 'pending' | 'approved' | 'partial' | 'received' | 'rejected' | 'cancelled'
export type BillStatus = 'unpaid' | 'partial' | 'paid'

export interface PoItem {
  id: number; product_id: number; name: string; sku?: string
  quantity: string; received_quantity: string; returned_quantity: string; unit_cost: string; line_total: string
}

export interface SupplierBill {
  id: number; number: string; supplier_id: number; purchase_order_id?: number | null; supplier_reference?: string
  bill_date: string; due_date: string; total: string; paid_total: string; returned_total: string; balance_due: number
  status: BillStatus; description?: string
  supplier?: { id: number; name: string; phone?: string }; purchase_order?: { id: number; number: string } | null
  account?: { id: number; code: string; name: string } | null
  payments?: Array<{ id: number; amount: string; method: string; reference?: string; paid_at: string; payer?: { first_name: string; last_name: string } }>
}

export interface PurchaseOrder {
  id: number; number: string; status: PoStatus; order_date: string; expected_date?: string | null
  total: string; received_total: string; returned_total: string; notes?: string
  supplier_id: number; warehouse_id: number; created_by?: number
  supplier?: Supplier; warehouse?: { id: number; name: string }; items?: PoItem[]; items_count?: number
  bills?: SupplierBill[]
  creator?: { first_name: string; last_name: string } | null; approver?: { first_name: string; last_name: string } | null
}

export interface PoInput {
  supplier_id: number; warehouse_id?: number | null; order_date?: string; expected_date?: string | null; notes?: string
  items: Array<{ product_id: number; quantity: number; unit_cost?: number }>
}

export interface Paged<T> { data: T[]; meta: { total: number; per_page: number; current_page: number } }

export const payMethods = [
  { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }, { value: 'mobile', label: 'Mobile money' },
  { value: 'cheque', label: 'Cheque' }, { value: 'other', label: 'Other' },
]

type Lines = Array<{ item_id: number; quantity: number }>

export const purchasingApi = {
  orders: (params: Record<string, unknown>) => apiClient.get('/purchase-orders', { params }).then((r) => r.data as Paged<PurchaseOrder>),
  order: (id: string | number) => apiClient.get(`/purchase-orders/${id}`).then((r) => r.data.data as PurchaseOrder),
  createOrder: (data: PoInput) => apiClient.post('/purchase-orders', data).then((r) => r.data.data as PurchaseOrder),
  updateOrder: (id: number, data: PoInput) => apiClient.put(`/purchase-orders/${id}`, data).then((r) => r.data.data as PurchaseOrder),
  approve: (id: number) => apiClient.post(`/purchase-orders/${id}/approve`).then((r) => r.data),
  reject: (id: number) => apiClient.post(`/purchase-orders/${id}/reject`).then((r) => r.data),
  cancel: (id: number) => apiClient.post(`/purchase-orders/${id}/cancel`).then((r) => r.data),
  receive: (id: number, data: { lines: Lines; supplier_reference?: string; bill_date?: string }) =>
    apiClient.post(`/purchase-orders/${id}/receive`, data).then((r) => r.data),
  returnItems: (id: number, data: { lines: Lines; reason?: string }) => apiClient.post(`/purchase-orders/${id}/return`, data).then((r) => r.data),

  bills: (params: Record<string, unknown>) => apiClient.get('/supplier-bills', { params }).then((r) => r.data as Paged<SupplierBill>),
  bill: (id: string | number) => apiClient.get(`/supplier-bills/${id}`).then((r) => r.data.data as SupplierBill),
  createBill: (data: Record<string, unknown>) => apiClient.post('/supplier-bills', data).then((r) => r.data.data as SupplierBill),
  pay: (id: number, data: { amount: number; method: string; reference?: string; date?: string }) =>
    apiClient.post(`/supplier-bills/${id}/pay`, data).then((r) => r.data),

  statement: (id: string | number) => apiClient.get(`/suppliers/${id}/statement`).then((r) => r.data.data as {
    supplier: Supplier; balance: number
    lines: Array<{ date: string; type: 'bill' | 'return' | 'payment'; reference?: string; description: string; debit: number; credit: number; balance: number; bill_id: number }>
  }),
  payables: () => apiClient.get('/reports/payables').then((r) => r.data.data as {
    rows: Array<{ supplier_id: number; supplier: string; current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; total: number }>
    totals: Record<string, number>
  }),
  purchases: (params: { from?: string; to?: string }) => apiClient.get('/reports/purchases', { params }).then((r) => r.data.data as {
    from: string; to: string; total_received: number; total_returned: number
    orders: { count: number; open: number; value: number }
    by_supplier: Array<{ supplier: string; bills: number; received: number; returned: number; paid: number }>
    by_product: Array<{ product: string; sku?: string; quantity: number; value: number }>
  }),
}
