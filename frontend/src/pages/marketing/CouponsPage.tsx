import { Badge } from '@/components/ui/Badge'
import { ResourcePage } from '@/components/resource/ResourcePage'
import type { Coupon } from '@/api/crm'
import { formatDate, money } from '@/utils/format'

const worth = (c: Coupon) => (c.type === 'percent' ? `${Number(c.value)}% off${c.max_discount ? `, up to ${money(c.max_discount)}` : ''}` : `${money(c.value)} off`)
const state = (c: Coupon): [string, 'success' | 'default' | 'warning'] => {
  const today = new Date().toISOString().slice(0, 10)
  if (c.status !== 'active') return ['Off', 'default']
  if (c.ends_at && c.ends_at.slice(0, 10) < today) return ['Ended', 'default']
  if (c.starts_at && c.starts_at.slice(0, 10) > today) return ['Starts later', 'warning']
  if (c.max_uses && c.used_count >= c.max_uses) return ['Used up', 'default']
  return ['Live', 'success']
}

export function CouponsPage() {
  return (
    <ResourcePage<Coupon>
      title="Coupons" subtitle="Discount codes customers give at the till or on an order. Each use is counted."
      endpoint="/coupons" module="marketing" singular="coupon" searchPlaceholder="Search codes…"
      columns={[
        { key: 'code', header: 'Code', cell: (c) => <div><p className="font-mono font-semibold">{c.code}</p><p className="text-xs text-gray-500">{c.description ?? ''}</p></div> },
        { key: 'value', header: 'Gives', cell: worth },
        { key: 'min_order', header: 'Min. order', align: 'right', cell: (c) => (Number(c.min_order) ? money(c.min_order) : '—') },
        { key: 'used_count', header: 'Used', align: 'right', cell: (c) => `${c.used_count}${c.max_uses ? ` / ${c.max_uses}` : ''}` },
        { key: 'ends_at', header: 'Runs', cell: (c) => (c.starts_at || c.ends_at ? `${c.starts_at ? formatDate(c.starts_at) : 'now'} – ${c.ends_at ? formatDate(c.ends_at) : 'no end'}` : 'Always') },
        { key: 'status', header: 'Status', cell: (c) => { const [l, v] = state(c); return <Badge variant={v}>{l}</Badge> } },
      ]}
      canDelete={(c) => c.used_count === 0}
      toPayload={(f) => ({ ...f, code: String(f.code ?? '').toUpperCase().trim() })}
      fields={[
        { name: 'code', label: 'Code', required: true, placeholder: 'e.g. EID500', hint: 'Customers type this. Letters and numbers.' },
        { name: 'description', label: 'What it is for', placeholder: 'e.g. Eid offer' },
        { name: 'type', label: 'Discount type', type: 'select', defaultValue: 'percent', options: [{ value: 'percent', label: 'Percent off' }, { value: 'fixed', label: 'Fixed amount off' }] },
        { name: 'value', label: 'Discount', type: 'number', step: '0.01', required: true, hint: 'Percent (e.g. 10) or amount (e.g. 500).' },
        { name: 'min_order', label: 'Minimum order', type: 'number', step: '0.01', defaultValue: 0 },
        { name: 'max_discount', label: 'Biggest discount', type: 'number', step: '0.01', hint: 'For percent codes. Empty means no cap.' },
        { name: 'max_uses', label: 'How many uses', type: 'number', hint: 'Empty means unlimited.' },
        { name: 'status', label: 'Status', type: 'select', defaultValue: 'active', options: [{ value: 'active', label: 'On' }, { value: 'inactive', label: 'Off' }] },
        { name: 'starts_at', label: 'Starts', type: 'date' },
        { name: 'ends_at', label: 'Ends', type: 'date' },
      ]}
      toForm={(c) => ({ ...c, starts_at: c.starts_at?.slice(0, 10) ?? '', ends_at: c.ends_at?.slice(0, 10) ?? '' })}
    />
  )
}
