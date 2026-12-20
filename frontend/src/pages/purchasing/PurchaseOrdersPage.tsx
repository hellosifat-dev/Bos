import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { purchasingApi, type PurchaseOrder } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, money } from '@/utils/format'
import { PoStatusBadge } from './purchasingUi'

const statuses = [
  { value: 'pending', label: 'Waiting for approval' }, { value: 'approved,partial', label: 'To receive' },
  { value: 'received', label: 'Received' }, { value: 'rejected,cancelled', label: 'Rejected or cancelled' },
]

export function PurchaseOrdersPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const term = useDebouncedValue(search.trim(), 300)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['purchase-orders', page, term, status],
    placeholderData: keepPreviousData,
    queryFn: () => purchasingApi.orders({ page, search: term || undefined, status: status || undefined }),
  })

  const columns: Column<PurchaseOrder>[] = [
    { key: 'number', header: 'Order', cell: (o) => <span className="font-medium text-primary-700">{o.number}</span> },
    { key: 'order_date', header: 'Date', cell: (o) => formatDate(o.order_date) },
    { key: 'supplier', header: 'Supplier', cell: (o) => o.supplier?.name ?? '—' },
    { key: 'warehouse', header: 'Deliver to', cell: (o) => o.warehouse?.name ?? '—' },
    { key: 'status', header: 'Status', cell: (o) => <PoStatusBadge status={o.status} /> },
    { key: 'total', header: 'Total', align: 'right', cell: (o) => money(o.total) },
    { key: 'received_total', header: 'Received', align: 'right', cell: (o) => (Number(o.received_total) ? money(o.received_total) : '—') },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Purchase orders</h1>
          <p className="text-sm text-gray-500">Order from suppliers, get approval, then receive the goods into stock.</p>
        </div>
        {can('create', 'purchasing') && (
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/app/purchase-orders/new')}>New purchase order</Button>
        )}
      </div>
      <Card padding="none">
        <div className="grid grid-cols-1 gap-3 border-b border-gray-100 p-4 sm:grid-cols-3">
          <Input placeholder="Order number…" aria-label="Search by order number" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} placeholder="All statuses" options={statuses} />
        </div>
        <Table columns={columns} data={data?.data ?? []} keyExtractor={(o) => o.id} loading={isLoading} error={error} onRetry={() => refetch()}
               onRowClick={(o) => navigate(`/app/purchase-orders/${o.id}`)} rowLabel={(o) => `Open ${o.number}`}
               emptyMessage="No purchase orders yet. Raise one when stock runs low." />
        {data?.meta && data.meta.total > data.meta.per_page && (
          <div className="border-t p-4"><Pagination page={page} total={data.meta.total} perPage={data.meta.per_page} onChange={setPage} /></div>
        )}
      </Card>
    </div>
  )
}
