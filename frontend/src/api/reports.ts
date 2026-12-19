import apiClient from './client'

/** Account line as returned by the accounting reports. */
export interface ReportAccount {
  id: number; code: string; name: string; type?: string; system_key?: string | null
  balance: number; debit_balance?: number; credit_balance?: number
}

export interface ProfitLossReport {
  income: ReportAccount[]; expenses: ReportAccount[]
  total_income: number; cost_of_sales: number; gross_profit: number; operating_expenses: number; net_profit: number
}

export interface BalanceSheetReport {
  assets: ReportAccount[]; liabilities: ReportAccount[]; equity: ReportAccount[]
  total_assets: number; total_liabilities: number; total_equity: number; current_earnings: number; balanced: boolean
}

export interface TrialBalanceReport { accounts: ReportAccount[]; total_debit: number; total_credit: number }

export interface SalesReport {
  totals: { orders: number; net: number; returns: number; average_order: number }
  daily: Array<{ date: string; orders: number; tax: number; returns: number; net: number }>
  top_products: Array<{ product_id: number; name: string; quantity: number; revenue: number }>
  payments: Array<{ method: string; amount: number }>
}

export interface InventoryReport {
  total_cost_value: number; total_retail_value: number; low_stock: number
  by_category: Array<{ category: string; products: number; quantity: number; cost_value: number; retail_value: number }>
}

export interface ExpensesReport {
  by_account: Array<{ code: string; account: string; count: number; amount: number }>
  total: number
}

export interface ReportMap {
  'profit-loss': ProfitLossReport
  'balance-sheet': BalanceSheetReport
  'trial-balance': TrialBalanceReport
  'sales': SalesReport
  'inventory': InventoryReport
  'expenses': ExpensesReport
}

export type ReportKey = keyof ReportMap

/** A report together with its key, so the union narrows on `report.key`. */
export type LoadedReport = { [K in ReportKey]: { key: K; data: ReportMap[K] } }[ReportKey]

export const reportsApi = {
  get: <K extends ReportKey>(key: K, params: Record<string, string>) =>
    apiClient.get<{ data: ReportMap[K] }>(`/reports/${key}`, { params })
      .then((r) => ({ key, data: r.data.data }) as LoadedReport),
}
