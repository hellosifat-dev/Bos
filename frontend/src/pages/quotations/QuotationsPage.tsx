import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { crmApi, type Quotation } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, money } from '@/utils/format'
import { QuoteStatusBadge } from '../crm/crmUi'

const statuses = [
  { value: 'open', label: 'Open (draft or sent)' }, { value: '', label: 'All' }, { value: 'accepted', label: 'Accepted' },
  { value: 'converted', label: 'Turned into orders' }, { value: 'declined', label: 'Declined' }, { value: 'expired', label: 'Expired' },
]

export function QuotationsPage() {
  const navigate = useNavigate()
  const { can } = usePermission()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('open')
  const term = useDebouncedValue(search.trim(), 300)
  const query = { page, status: status || undefined, search: term || undefined }
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['quotations', query], placeholderData: keepPreviousData, queryFn: () => crmApi.quotations(query) })

  const columns: Column<Quotation>[] = [
    { key: 'number', header: 'Quotation', cell: (q) => <span className="font-medium text-primary-700">{q.number}</span> },
    { key: 'customer', header: 'Customer', cell: (q) => <div><p>{q.customer?.name}</p>{q.deal && <p className="text-xs text-gray-500">{q.deal.title}</p>}</div> },
    { key: 'quote_date', header: 'Date', cell: (q) => formatDate(q.quote_date) },
    { key: 'valid_until', header: 'Valid until', cell: (q) => (q.valid_until ? formatDate(q.valid_until) : '—') },
    { key: 'status', header: 'Status', cell: (q) => <QuoteStatusBadge status={q.status} expired={q.expired} /> },
    { key: 'total', header: 'Total', align: 'right', cell: (q) => money(q.total) },
  ]
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Quotations</h1>
          <p className="text-sm text-gray-500">Price offers for customers. When they say yes, turn one into an invoice in one click.</p>
        </div>
        {can('create', 'quotations') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/app/quotations/new')}>New quotation</Button>}
      </div>
      <Card padding="none">
        <div className="grid grid-cols-1 gap-3 border-b border-gray-100 p-4 sm:grid-cols-3">
          <Input placeholder="Number or customer…" aria-label="Search quotations" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} options={statuses} />
        </div>
        <Table columns={columns} data={data?.data ?? []} keyExtractor={(q) => q.id} loading={isLoading} error={error} onRetry={() => refetch()}
               onRowClick={(q) => navigate(`/app/quotations/${q.id}`)} rowLabel={(q) => `Open ${q.number}`} emptyMessage="No quotations here." />
        {data?.meta && data.meta.total > data.meta.per_page && (
          <div className="border-t p-4"><Pagination page={page} total={data.meta.total} perPage={data.meta.per_page} onChange={setPage} /></div>
        )}
      </Card>
    </div>
  )
}
