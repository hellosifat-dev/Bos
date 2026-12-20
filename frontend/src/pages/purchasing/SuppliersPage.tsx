import { useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import type { Supplier } from '@/api/purchasing'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ResourcePage } from '@/components/resource/ResourcePage'
import { money } from '@/utils/format'

export function SuppliersPage() {
  const navigate = useNavigate()
  return (
    <ResourcePage<Supplier>
      title="Suppliers" subtitle="Who you buy from, what you owe them and their payment terms."
      endpoint="/suppliers" module="suppliers" singular="supplier" searchPlaceholder="Search name, code, phone…"
      columns={[
        { key: 'name', header: 'Supplier', cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-gray-500">{r.contact_person ?? r.code ?? ''}</p></div> },
        { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—' },
        { key: 'payment_terms_days', header: 'Terms', cell: (r) => (r.payment_terms_days ? `${r.payment_terms_days} days` : 'On receipt') },
        { key: 'open_orders_count', header: 'Open orders', align: 'right' },
        { key: 'balance_due', header: 'We owe', align: 'right', cell: (r) =>
          (r.balance_due ?? 0) > 0 ? <span className="font-medium text-red-600">{money(r.balance_due)}</span> : money(r.balance_due ?? 0) },
        { key: 'status', header: 'Status', cell: (r) => <Badge variant={r.status === 'active' ? 'success' : 'default'}>{r.status}</Badge> },
      ]}
      rowActions={(r) => (
        <Button variant="ghost" size="sm" aria-label={`Statement for ${r.name}`} onClick={() => navigate(`/app/suppliers/${r.id}`)}>
          <FileText className="h-4 w-4" />
        </Button>
      )}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'code', label: 'Code', placeholder: 'e.g. SUP-01' },
        { name: 'contact_person', label: 'Contact person' },
        { name: 'phone', label: 'Phone' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'tax_number', label: 'Tax number' },
        { name: 'payment_terms_days', label: 'Payment terms (days)', type: 'number', defaultValue: 0, hint: 'Bills fall due this many days after the goods arrive.' },
        { name: 'opening_balance', label: 'Opening balance', type: 'number', step: '0.01', createOnly: true, hint: 'What you already owe them today.' },
        { name: 'address', label: 'Address', span: 2 },
        { name: 'status', label: 'Status', type: 'select', defaultValue: 'active',
          options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
        { name: 'notes', label: 'Notes', type: 'textarea', span: 2 },
      ]}
    />
  )
}
