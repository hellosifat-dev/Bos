import { format, formatDistanceToNow } from 'date-fns'
import { useAuthStore } from '@/stores/authStore'

export function formatDate(date: string | Date, pattern = 'MMM d, yyyy') {
  return format(new Date(date), pattern)
}

export function formatDateTime(date: string | Date) {
  return format(new Date(date), 'MMM d, yyyy HH:mm')
}

export function timeAgo(date: string | Date) {
  return formatDistanceToNow(new Date(date), { addSuffix: true })
}

const currencyFormatters = new Map<string, Intl.NumberFormat>()

export function formatCurrency(amount: number, currency = 'USD', locale = 'en-US') {
  const key = `${locale}|${currency}`
  let fmt = currencyFormatters.get(key)
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { style: 'currency', currency })
    currencyFormatters.set(key, fmt)
  }
  return fmt.format(amount)
}

export function formatNumber(n: number) {
  return new Intl.NumberFormat().format(n)
}

export function truncate(str: string, max = 50) {
  return str.length > max ? str.slice(0, max) + '…' : str
}

export function initials(name: string) {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

interface ApiErrorShape {
  response?: {
    status?: number
    headers?: Record<string, unknown>
    data?: { message?: string; errors?: Record<string, string[]> }
  }
  message?: string
}

/** Seconds from a Retry-After header (delta-seconds or HTTP date), if present. */
export function retryAfterSeconds(err: unknown): number | null {
  const raw = (err as ApiErrorShape)?.response?.headers?.['retry-after']
  if (raw === undefined || raw === null || raw === '') return null
  const n = Number(raw)
  if (Number.isFinite(n)) return Math.max(0, Math.ceil(n))
  const at = Date.parse(String(raw))
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : null
}

/** Best-effort extraction of a human-readable message from an API/axios error. */
export function getErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  const e = err as ApiErrorShape
  const data = e?.response?.data

  if (e?.response?.status === 429) {
    const secs = retryAfterSeconds(err)
    if (data?.message) return data.message
    return secs !== null
      ? `Too many attempts. Try again in ${secs} second${secs === 1 ? '' : 's'}.`
      : 'Too many attempts. Please wait a moment and try again.'
  }

  const first = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined
  return first || data?.message || e?.message || fallback
}

/** Currency of the active business (non-reactive read, safe outside React). */
export function currentCurrency(): string {
  return useAuthStore.getState().currentBusiness?.currency || 'USD'
}

/** Reactive currency of the active business, for components that must re-render on change. */
export function useCurrency(): string {
  return useAuthStore((s) => s.currentBusiness?.currency || 'USD')
}

/**
 * Format an amount in the current business currency.
 * Reads the store state directly (no JSON parsing per call). The app content is
 * re-mounted when the business changes, so rendered amounts follow the new currency.
 */
export function money(amount: number | string | null | undefined, currency = currentCurrency()): string {
  const n = Number(amount ?? 0)
  const value = Number.isFinite(n) ? n : 0
  try { return formatCurrency(value, currency) } catch { return value.toFixed(2) }
}
