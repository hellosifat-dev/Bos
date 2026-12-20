import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Download, Pencil, Plus, Trash2 } from 'lucide-react'
import apiClient from '@/api/client'
import { downloadCsv, marketingApi, type Segment, type SegmentFilters } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { getErrorMessage, money } from '@/utils/format'

const describe = (f: SegmentFilters) => {
  const parts: string[] = []
  if (f.group) parts.push(`group ${f.group}`)
  if (f.min_spent) parts.push(`spent ${money(f.min_spent)}+`)
  if (f.max_spent) parts.push(`spent under ${money(f.max_spent)}`)
  if (f.min_orders) parts.push(`${f.min_orders}+ orders`)
  if (f.bought_within_days) parts.push(`bought in last ${f.bought_within_days} days`)
  if (f.not_bought_days) parts.push(`no purchase for ${f.not_bought_days} days`)
  if (f.min_points) parts.push(`${f.min_points}+ points`)
  if (f.owes) parts.push('owes money')
  if (f.has_phone) parts.push('has phone')
  if (f.has_email) parts.push('has email')
  return parts.length ? parts.join(', ') : 'Every customer'
}

export function SegmentsPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [editing, setEditing] = useState<Segment | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Segment | null>(null)
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['segments'], queryFn: () => apiClient.get('/segments', { params: { all: 1 } }).then((r) => r.data.data as Segment[]),
  })
  const remove = useMutation({
    mutationFn: (s: Segment) => apiClient.delete(`/segments/${s.id}`),
    onSuccess: () => { toast.success('List deleted.'); qc.invalidateQueries({ queryKey: ['segments'] }); setDeleting(null) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Customer lists</h1>
          <p className="text-sm text-gray-500">Groups of customers picked by what they buy. Lists update themselves; export one for an SMS or email tool.</p>
        </div>
        {can('create', 'marketing') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>New list</Button>}
      </div>
      {isLoading ? <Spinner /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : (data?.length ?? 0) === 0 ? (
        <Card><p className="py-6 text-center text-sm text-gray-500">No lists yet. Try "Bought in the last 30 days and spent 5,000+" for your best customers.</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data!.map((s) => (
            <Card key={s.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold text-gray-900">{s.name}</h2>
                  <p className="text-sm text-gray-500">{describe(s.filters ?? {})}</p>
                </div>
                <p className="text-right"><span className="block text-2xl font-semibold">{s.customers_count}</span><span className="text-xs text-gray-500">customers</span></p>
              </div>
              <div className="mt-4 flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => downloadCsv(`/segments/${s.id}/export`, `${s.name}.csv`).catch((e) => toast.error(getErrorMessage(e)))}>Export CSV</Button>
                {can('edit', 'marketing') && <Button size="sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></Button>}
                {can('delete', 'marketing') && <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><Trash2 className="h-4 w-4 text-red-500" /></Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <SegmentModal segment={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} variant="danger" title={`Delete ${deleting?.name}?`} confirmLabel="Delete"
                     loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)}>Campaigns that used it keep their numbers.</ConfirmDialog>
    </div>
  )
}

function SegmentModal({ segment, onClose }: { segment: Segment | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(segment?.name ?? '')
  const [f, setF] = useState<SegmentFilters>(segment?.filters ?? {})
  const debounced = useDebouncedValue(f, 400)
  const set = (k: keyof SegmentFilters, v: unknown) => setF((x) => ({ ...x, [k]: v === '' || v === false ? undefined : v }))
  const preview = useMutation({ mutationFn: (filters: SegmentFilters) => marketingApi.previewSegment(filters) })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { preview.mutate(debounced) }, [debounced])

  const save = useMutation({
    mutationFn: () => (segment ? apiClient.put(`/segments/${segment.id}`, { name, filters: f }) : apiClient.post('/segments', { name, filters: f })),
    onSuccess: () => { toast.success('List saved.'); qc.invalidateQueries({ queryKey: ['segments'] }); onClose() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  const num = (k: keyof SegmentFilters, label: string, hint?: string) => (
    <Input label={label} type="number" min="0" hint={hint} value={(f[k] as string | number | undefined) ?? ''} onChange={(e) => set(k, e.target.value)} />
  )
  const box = (k: keyof SegmentFilters, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="rounded border-gray-300" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} /> {label}</label>
  )
  const count = preview.data?.data.count

  return (
    <Modal open onClose={onClose} size="lg" title={segment ? `Edit ${segment.name}` : 'New customer list'}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save list</Button></>}>
      <div className="space-y-5">
        <Input label="Name *" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. VIP customers" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Customer group" value={f.group ?? ''} onChange={(e) => set('group', e.target.value)} placeholder="e.g. Wholesale" />
          {num('min_orders', 'At least this many orders')}
          {num('min_spent', 'Spent at least')}
          {num('max_spent', 'Spent less than')}
          {num('bought_within_days', 'Bought in the last … days', 'Recent buyers')}
          {num('not_bought_days', 'Nothing bought for … days', 'Customers drifting away')}
          {num('min_points', 'At least this many points')}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">{box('has_phone', 'Has a phone number')}{box('has_email', 'Has an email')}{box('owes', 'Owes money')}</div>
        <div className="rounded-lg bg-gray-50 p-4" aria-live="polite">
          <p className="text-sm font-medium text-gray-900">{count === undefined ? 'Counting…' : `${count} customer${count === 1 ? '' : 's'} match right now`}</p>
          {(preview.data?.data.sample.length ?? 0) > 0 && <p className="mt-1 text-xs text-gray-500">{preview.data!.data.sample.map((c) => c.name).join(', ')}{count! > 5 ? ' and more' : ''}</p>}
        </div>
      </div>
    </Modal>
  )
}
