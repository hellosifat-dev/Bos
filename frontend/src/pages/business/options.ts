import type { BusinessType } from '@/types'

/** Shared select options for creating and editing a business. */
/** Every business type. A business can pick several; each switches on the apps it needs. */
export const businessTypeOptions: { value: BusinessType; label: string; hint: string }[] = [
  { value: 'retail',        label: 'Retail shop',              hint: 'Counter sales, stock, cash' },
  { value: 'ecommerce',     label: 'Online shop',              hint: 'Orders, delivery, customers' },
  { value: 'wholesale',     label: 'Wholesale / distribution', hint: 'Bulk orders, credit, dispatch' },
  { value: 'b2b',           label: 'B2B sales',                hint: 'Quotes, invoices, accounts' },
  { value: 'restaurant',    label: 'Restaurant / cafe',        hint: 'Tables, kitchen, menu' },
  { value: 'service',       label: 'Service business',         hint: 'Salon, clinic, repair, bookings' },
  { value: 'manufacturing', label: 'Manufacturing',            hint: 'Materials, production, BOM' },
  { value: 'pharmacy',      label: 'Pharmacy / grocery',       hint: 'Batches and expiry dates' },
  { value: 'corporate',     label: 'Corporate office',         hint: 'People, projects, office' },
  { value: 'multi_branch',  label: 'Multi-branch chain',       hint: 'Several outlets, one ledger' },
  { value: 'subscription',  label: 'Subscription business',    hint: 'Recurring invoices' },
  { value: 'other',         label: 'Other',                    hint: 'Start with the basics' },
]

export const countryOptions = [
  { value: 'BD', label: 'Bangladesh' },
  { value: 'IN', label: 'India' },
  { value: 'US', label: 'United States' },
  { value: 'GB', label: 'United Kingdom' },
  { value: 'AU', label: 'Australia' },
  { value: 'SG', label: 'Singapore' },
  { value: 'AE', label: 'UAE' },
]

export const currencyOptions = [
  { value: 'BDT', label: 'BDT — Bangladeshi Taka' },
  { value: 'INR', label: 'INR — Indian Rupee' },
  { value: 'USD', label: 'USD — US Dollar' },
  { value: 'GBP', label: 'GBP — British Pound' },
  { value: 'AUD', label: 'AUD — Australian Dollar' },
  { value: 'SGD', label: 'SGD — Singapore Dollar' },
  { value: 'AED', label: 'AED — UAE Dirham' },
]

export const timezoneOptions = [
  { value: 'Asia/Dhaka',        label: 'Asia/Dhaka (UTC+6)' },
  { value: 'Asia/Kolkata',      label: 'Asia/Kolkata (UTC+5:30)' },
  { value: 'America/New_York',  label: 'America/New_York (UTC-5)' },
  { value: 'Europe/London',     label: 'Europe/London (UTC+0)' },
  { value: 'Australia/Sydney',  label: 'Australia/Sydney (UTC+11)' },
  { value: 'Asia/Singapore',    label: 'Asia/Singapore (UTC+8)' },
  { value: 'Asia/Dubai',        label: 'Asia/Dubai (UTC+4)' },
]

export const languageOptions = [
  { value: 'en', label: 'English' },
  { value: 'bn', label: 'Bangla' },
]

/** 0 = Sunday … 6 = Saturday (matches settings.weekend_days on the API). */
export const weekdayOptions = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
]

/** Keep the business's current value selectable even if it is not in the short list. */
export function withCurrent(options: { value: string; label: string }[], current?: string | null) {
  if (!current || options.some((o) => o.value === current)) return options
  return [{ value: current, label: current }, ...options]
}
