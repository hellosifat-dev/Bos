import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Trash2 } from 'lucide-react'
import { apiClient } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { Table, Pagination, type Column } from '@/components/ui/Table'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'

interface Entry { id: number; number: string; date: string; description: string; reference?: string; total: string; source_type?: string | null }
interface EntryDetail extends Entry { lines: Array<{ id: number; debit: string; credit: string; description?: string; account: { code: string; name: string } }> }
interface AccountOpt { id: number; code: string; name: string }
interface Line { key: number; account: AccountOpt | null; debit: string; credit: string }

let lineKey = 0
const blank = (): Line => ({ key: ++lineKey, account: null, debit: '', credit: '' })

export function JournalPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [viewing, setViewing] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA'))
  const [description, setDescription] = useState('')
  const [reference, setReference] = useState('')
  const [lines, setLines] = useState<Line[]>(() => [blank(), blank()])
  const term = useDebouncedValue(search.trim(), 300)

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['journal', page, term],
    queryFn: () => apiClient.get('/journal-entries', { params: { page, search: term || undefined } })
      .then((r) => r.data as { data: Entry[]; meta: { total: number; per_page: number } }),
    placeholderData: keepPreviousData,
  })
  const { data: detail, isLoading: detailLoading, error: detailError, refetch: refetchDetail } = useQuery({
    queryKey: ['journal-entry', viewing],
    queryFn: () => apiClient.get(`/journal-entries/${viewing}`).then((r) => r.data.data as EntryDetail),
    enabled: !!viewing,
  })

  const debits = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0)
  const credits = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0)
  const balanced = debits > 0 && Math.abs(debits - credits) < 0.005

  const post = useMutation({
    mutationFn: () => apiClient.post('/journal-entries', {
      date, description, reference: reference || undefined,
      lines: lines.filter((l) => l.account).map((l) => ({ account_id: Number(l.account!.id), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 })),
    }),
    onSuccess: () => {
      toast.success('Journal entry posted.')
      qc.invalidateQueries({ queryKey: ['journal'] }); qc.invalidateQueries({ queryKey: ['/accounts'] })
      setOpen(false); setLines([blank(), blank()]); setDescription(''); setReference('')
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const columns: Column<Entry>[] = [
    { key: 'date', header: 'Date', cell: (e) => formatDate(e.date) },
    { key: 'number', header: 'Entry', cell: (e) => <span className="font-medium">{e.number}</span> },
    { key: 'description', header: 'Description' },
    { key: 'source', header: 'Source', cell: (e) => e.source_type ? <span className="text-xs text-gray-500">{e.source_type.split('\\').pop()}</span> : <span className="text-xs text-gray-500">Manual</span> },
    { key: 'total', header: 'Amount', align: 'right', cell: (e) => money(e.total) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Journal</h1>
        {can('create', 'accounting') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New entry</Button>}
      </div>
      <Card padding="none">
        <div className="border-b p-4"><Input placeholder="Search entry number or description…" aria-label="Search journal entries" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></div>
        <Table columns={columns} data={data?.data ?? []} keyExtractor={(e) => e.id} loading={isLoading}
               error={error} onRetry={() => refetch()}
               onRowClick={(e) => setViewing(e.id)} rowLabel={(e) => `View entry ${e.number}`} emptyMessage="No journal entries yet." />
        {data?.meta && data.meta.total > data.meta.per_page && (
          <div className="border-t p-4"><Pagination page={page} total={data.meta.total} perPage={data.meta.per_page} onChange={setPage} /></div>
        )}
      </Card>

      <Modal open={!!viewing} onClose={() => setViewing(null)} title={detail ? `${detail.number} · ${formatDate(detail.date)}` : 'Journal entry'} size="lg">
        {detailLoading && <div className="flex justify-center py-8"><Spinner /></div>}
        {detailError && !detail && <ErrorState error={detailError} title="Could not load this entry." onRetry={() => refetchDetail()} compact />}
        {detail && (
          <div className="space-y-3 text-sm">
            <p className="text-gray-600">{detail.description}{detail.reference ? ` · ${detail.reference}` : ''}</p>
            <table className="w-full">
              <thead className="border-b text-left text-xs uppercase text-gray-500"><tr><th className="py-2">Account</th><th className="py-2 text-right">Debit</th><th className="py-2 text-right">Credit</th></tr></thead>
              <tbody className="divide-y">
                {detail.lines.map((l) => (
                  <tr key={l.id}><td className="py-2">{l.account.code} · {l.account.name}</td>
                    <td className="py-2 text-right">{Number(l.debit) ? money(l.debit) : ''}</td>
                    <td className="py-2 text-right">{Number(l.credit) ? money(l.credit) : ''}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <Modal open={open} onClose={() => setOpen(false)} title="New journal entry" size="xl"
             footer={<div className="flex items-center justify-between gap-2">
               <span className={`text-sm ${balanced ? 'text-green-700' : 'text-red-600'}`}>Debits {money(debits)} · Credits {money(credits)}</span>
               <div className="flex gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
                 <Button disabled={!balanced || !description} loading={post.isPending} onClick={() => post.mutate()}>Post entry</Button></div>
             </div>}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
            <Input label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          {lines.map((l, i) => (
            <div key={l.key} className="grid grid-cols-[1fr_110px_110px_40px] gap-2">
              <AsyncCombobox<AccountOpt>
                endpoint="/accounts"
                ariaLabel={`Account, line ${i + 1}`}
                placeholder="Search accounts…"
                value={l.account}
                onChange={(a) => setLine(l.key, { account: a })}
                getLabel={(a) => `${a.code} · ${a.name}`}
              />
              <Input aria-label={`Debit, line ${i + 1}`} type="number" min="0" step="any" placeholder="Debit" value={l.debit} onChange={(e) => setLine(l.key, { debit: e.target.value, credit: '' })} />
              <Input aria-label={`Credit, line ${i + 1}`} type="number" min="0" step="any" placeholder="Credit" value={l.credit} onChange={(e) => setLine(l.key, { credit: e.target.value, debit: '' })} />
              <Button variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.length > 2 ? ls.filter((x) => x.key !== l.key) : ls)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((ls) => [...ls, blank()])}>Add line</Button>
        </div>
      </Modal>
    </div>
  )
}
