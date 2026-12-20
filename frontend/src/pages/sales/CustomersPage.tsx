import { useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ResourcePage } from '@/components/resource/ResourcePage'
import { money } from '@/utils/format'

interface Row {
  id: number; name: string; email?: string; phone?: string; status: string; customer_group?: string | null
  credit_limit?: string | null; loyalty_points?: string; orders_count?: number; total_spent?: string | null; balance_due?: number
}

export function CustomersPage() {
  const navigate = useNavigate()
  return (
    <ResourcePage<Row>
      title="Customers" subtitle="Everyone you sell to: what they bought, what they owe and their points."
      endpoint="/customers" module="customers" singular="customer" searchPlaceholder="Search name, email or phone…"
      columns={[
        { key: 'name', header: 'Name', cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-gray-500">{r.customer_group ?? r.email ?? ''}</p></div> },
        { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—' },
        { key: 'orders_count', header: 'Orders', align: 'right' },
        { key: 'total_spent', header: 'Total spent', align: 'right', cell: (r) => money(r.total_spent ?? 0) },
        { key: 'balance_due', header: 'Owes', align: 'right', cell: (r) =>
          (r.balance_due ?? 0) > 0 ? <span className="font-medium text-red-600">{money(r.balance_due)}</span> : money(0) },
        { key: 'loyalty_points', header: 'Points', align: 'right', cell: (r) => (Number(r.loyalty_points) ? Number(r.loyalty_points).toLocaleString() : '—') },
        { key: 'status', header: 'Status', cell: (r) => <Badge variant={r.status === 'active' ? 'success' : 'default'}>{r.status}</Badge> },
      ]}
      rowActions={(r) => (
        <Button variant="ghost" size="sm" aria-label={`Open ${r.name}`} onClick={() => navigate(`/app/customers/${r.id}`)}><FileText className="h-4 w-4" /></Button>
      )}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'phone', label: 'Phone' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'customer_group', label: 'Group', placeholder: 'e.g. Wholesale, VIP, Corporate' },
        { name: 'credit_limit', label: 'Credit limit', type: 'number', step: '0.01', hint: 'Most they may owe at once. Empty means no limit.' },
        { name: 'payment_terms_days', label: 'Payment terms (days)', type: 'number', defaultValue: 0, hint: 'Invoices fall due this many days after the sale.' },
        { name: 'birthday', label: 'Birthday', type: 'date' },
        { name: 'tax_number', label: 'Tax number' },
        { name: 'address', label: 'Address', span: 2 },
        { name: 'status', label: 'Status', type: 'select', defaultValue: 'active',
          options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
        { name: 'notes', label: 'Notes', type: 'textarea', span: 2 },
      ]}
    />
  )
}
