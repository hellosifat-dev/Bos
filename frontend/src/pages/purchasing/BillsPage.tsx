import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Plus } from 'lucide-react'
import { apiClient } from '@/api/client'
import { purchasingApi, type Supplier, type SupplierBill } from '@/api/purchasing'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate, getErrorMessage, money } from '@/utils/format'
import { BillStatusBadge, isOverdue } from './purchasingUi'

const views = [
  { value: 'open', label: 'To pay' }, { value: 'overdue', label: 'Overdue' }, { value: 'paid', label: 'Paid' }, { value: 'all', label: 'All bills' },
]

export function BillsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { can } = usePermission()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [view, setView] = useState('open')
  const [creating, setCreating] = useState(params.get('new') === '1')
  const term = useDebouncedValue(search.trim(), 300)

  const query = { page, search: term || undefined,
    status: view === 'open' ? 'unpaid,partial' : view === 'paid' ? 'paid' : undefined, overdue: view === 'overdue' ? 1 : undefined }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['bills', query], placeholderData: keepPreviousData, queryFn: () => purchasingApi.bills(query),
  })

  const columns: Column<SupplierBill>[] = [
    { key: 'number', header: 'Bill', cell: (b) => <div><p className="font-medium text-primary-700">{b.number}</p><p className="text-xs text-gray-500">{b.supplier_reference ?? b.purchase_order?.number ?? ''}</p></div> },
    { key: 'supplier', header: 'Supplier', cell: (b) => b.supplier?.name ?? '—' },
    { key: 'bill_date', header: 'Date', cell: (b) => formatDate(b.bill_date) },
    { key: 'due_date', header: 'Due', cell: (b) => <span className={isOverdue(b) ? 'font-medium text-red-600' : ''}>{formatDate(b.due_date)}</span> },
    { key: 'status', header: 'Status', cell: (b) => <BillStatusBadge status={b.status} /> },
    { key: 'total', header: 'Total', align: 'right', cell: (b) => money(b.total) },
    { key: 'balance_due', header: 'Owed', align: 'right', cell: (b) => (b.balance_due > 0 ? <span className="font-medium">{money(b.balance_due)}</span> : '—') },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Supplier bills</h1>
          <p className="text-sm text-gray-500">Bills come from received goods, or record one for a service. Pay them here.</p>
        </div>
        {can('create', 'purchasing') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Record a bill</Button>}
      </div>
      <Card padding="none">
        <div className="grid grid-cols-1 gap-3 border-b border-gray-100 p-4 sm:grid-cols-3">
          <Input placeholder="Bill or invoice number…" aria-label="Search bills" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
          <Select aria-label="Show" value={view} onChange={(e) => { setView(e.target.value); setPage(1) }} options={views} />
        </div>
        <Table columns={columns} data={data?.data ?? []} keyExtractor={(b) => b.id} loading={isLoading} error={error} onRetry={() => refetch()}
               onRowClick={(b) => navigate(`/app/bills/${b.id}`)} rowLabel={(b) => `Open ${b.number}`}
               emptyMessage={view === 'open' ? 'Nothing to pay. Every bill is settled.' : 'No bills here.'} />
        {data?.meta && data.meta.total > data.meta.per_page && (
          <div className="border-t p-4"><Pagination page={page} total={data.meta.total} perPage={data.meta.per_page} onChange={setPage} /></div>
        )}
      </Card>
      <NewBillModal open={creating} presetSupplier={params.get('supplier')}
                    onClose={() => { setCreating(false); if (params.get('new')) setParams({}, { replace: true }) }} />
    </div>
  )
}

function NewBillModal({ open, onClose, presetSupplier }: { open: boolean; onClose: () => void; presetSupplier: string | null }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [supplier, setSupplier] = useState<Supplier | null>(null)
  const [account, setAccount] = useState('')
  const [total, setTotal] = useState('')
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10))
  const [due, setDue] = useState('')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')

  const { data: accounts = [] } = useQuery({
    queryKey: ['options', '/accounts'], enabled: open,
    queryFn: () => apiClient.get('/accounts', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; code: string; name: string; type: string; is_active?: boolean }>),
  })
  useEffect(() => {
    if (open && presetSupplier && !supplier) {
      apiClient.get(`/suppliers/${presetSupplier}`).then((r) => setSupplier(r.data.data as Supplier)).catch(() => undefined)
    }
  }, [open, presetSupplier, supplier])

  const save = useMutation({
    mutationFn: () => purchasingApi.createBill({
      supplier_id: supplier!.id, account_id: Number(account), total: Number(total), bill_date: billDate,
      due_date: due || undefined, supplier_reference: reference || undefined, description: description || undefined,
    }),
    onSuccess: (b) => {
      toast.success(`Bill ${b.number} recorded.`)
      qc.invalidateQueries({ queryKey: ['bills'] })
      onClose()
      navigate(`/app/bills/${b.id}`)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const ready = supplier && account && Number(total) > 0
  return (
    <Modal open={open} onClose={onClose} title="Record a bill" subtitle="For services and costs that do not go into stock: rent, repairs, transport." size="lg"
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>Record bill</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <AsyncCombobox<Supplier> label="Supplier *" endpoint="/suppliers" placeholder="Search suppliers…" value={supplier} onChange={setSupplier} getLabel={(s) => s.name} />
        </div>
        <Select label="What it is for *" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Choose an account…"
                options={accounts.filter((a) => a.type === 'expense' || a.type === 'asset').map((a) => ({ value: String(a.id), label: `${a.code} · ${a.name}` }))} />
        <Input label="Amount *" type="number" min="0" step="0.01" value={total} onChange={(e) => setTotal(e.target.value)} />
        <Input label="Bill date" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
        <Input label="Due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} hint="Empty: the supplier's payment terms." />
        <Input label="Supplier's invoice number" value={reference} onChange={(e) => setReference(e.target.value)} />
        <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
    </Modal>
  )
}
