import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { marketingApi, type LoyaltySettings } from '@/api/crm'
import type { Customer } from '@/api/sales'
import { useAuthStore } from '@/stores/authStore'
import { AsyncCombobox } from '@/components/ui/AsyncCombobox'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { formatDate, getErrorMessage, money } from '@/utils/format'

export function LoyaltyPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const business = useAuthStore((s) => s.currentBusiness)
  const updateBusiness = useAuthStore((s) => s.updateBusiness)
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['loyalty'], queryFn: marketingApi.loyalty })
  const [s, setS] = useState<LoyaltySettings | null>(null)
  useEffect(() => { if (data) setS(data.settings) }, [data])

  const save = useMutation({
    mutationFn: () => marketingApi.saveLoyalty({ ...s!, spend_per_point: Number(s!.spend_per_point), point_value: Number(s!.point_value), min_redeem: Number(s!.min_redeem) }),
    onSuccess: () => {
      toast.success('Points settings saved.')
      if (business) updateBusiness({ settings: { ...(business.settings ?? {}), loyalty: s } })
      qc.invalidateQueries({ queryKey: ['loyalty'] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const [customer, setCustomer] = useState<Customer | null>(null)
  const [points, setPoints] = useState('')
  const [note, setNote] = useState('')
  const adjust = useMutation({
    mutationFn: () => marketingApi.adjustPoints(Number(customer!.id), Number(points), note),
    onSuccess: () => { toast.success('Points updated.'); setPoints(''); setNote(''); setCustomer(null); qc.invalidateQueries({ queryKey: ['loyalty'] }) },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  if (isLoading || !s) return <PageSpinner />
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} retrying={isFetching} />
  const spend = Number(s.spend_per_point) || 0
  const value = Number(s.point_value) || 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Loyalty points</h1>
        <p className="text-sm text-gray-500">Customers earn points on what they buy and spend them as a discount next time.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Points customers hold" value={data.outstanding.toLocaleString()} />
        <Stat label="Worth, if all spent" value={money(data.liability)} />
        <Stat label="Earned, last 30 days" value={data.earned_30d.toLocaleString()} />
        <Stat label="Spent, last 30 days" value={data.redeemed_30d.toLocaleString()} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold text-gray-900">How points work</h2>
          <label className="mt-4 flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="rounded border-gray-300" checked={s.enabled} disabled={!can('manage', 'loyalty')} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
            Give points on sales
          </label>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input label="Spend for 1 point" type="number" min="1" value={s.spend_per_point} disabled={!can('manage', 'loyalty')} onChange={(e) => setS({ ...s, spend_per_point: e.target.value as unknown as number })} />
            <Input label="1 point is worth" type="number" min="0" step="0.01" value={s.point_value} disabled={!can('manage', 'loyalty')} onChange={(e) => setS({ ...s, point_value: e.target.value as unknown as number })} />
            <Input label="Fewest points to use" type="number" min="0" value={s.min_redeem} disabled={!can('manage', 'loyalty')} onChange={(e) => setS({ ...s, min_redeem: e.target.value as unknown as number })} />
          </div>
          {spend > 0 && <p className="mt-3 text-sm text-gray-600">A {money(spend * 10)} sale earns 10 points, worth {money(10 * value)} off later ({spend ? ((value / spend) * 100).toFixed(1) : 0}% back).</p>}
          {can('manage', 'loyalty') && <Button className="mt-4" loading={save.isPending} onClick={() => save.mutate()}>Save settings</Button>}
        </Card>

        {can('edit', 'loyalty') && (
          <Card>
            <h2 className="font-semibold text-gray-900">Give or take points</h2>
            <p className="text-sm text-gray-500">For a birthday gift, a complaint or a correction. A minus number takes points away.</p>
            <div className="mt-4 space-y-4">
              <AsyncCombobox<Customer> label="Customer" endpoint="/customers" placeholder="Search customers…" value={customer} onChange={setCustomer}
                                       getLabel={(c) => c.name} getDescription={(c) => `${Number(c.loyalty_points ?? 0)} points`} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input label="Points" type="number" step="1" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="e.g. 50 or -20" />
                <Input label="Why" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Birthday gift" />
              </div>
              <Button disabled={!customer || !Number(points) || !note.trim()} loading={adjust.isPending} onClick={() => adjust.mutate()}>Update points</Button>
            </div>
          </Card>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card padding="none">
          <h2 className="px-5 pt-4 font-semibold text-gray-900">Most points</h2>
          {data.top.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">No one has points yet.</p> : (
            <ul className="mt-2 divide-y border-t">{data.top.map((c) => (
              <li key={c.id} className="flex justify-between px-5 py-2 text-sm">
                <Link className="text-primary-700 hover:underline" to={`/app/customers/${c.id}`}>{c.name}</Link><span className="font-medium">{Number(c.loyalty_points).toLocaleString()}</span>
              </li>))}
            </ul>
          )}
        </Card>
        <Card padding="none">
          <h2 className="px-5 pt-4 font-semibold text-gray-900">Latest changes</h2>
          {data.recent.length === 0 ? <p className="px-5 py-6 text-sm text-gray-500">Nothing yet.</p> : (
            <ul className="mt-2 divide-y border-t">{data.recent.map((t) => (
              <li key={t.id} className="flex justify-between gap-3 px-5 py-2 text-sm">
                <span className="min-w-0"><span className="block truncate">{t.customer?.name} · {t.note ?? t.type}</span><span className="text-xs text-gray-500">{formatDate(t.created_at)}{t.order ? ` · ${t.order.number}` : ''}</span></span>
                <span className={Number(t.points) < 0 ? 'text-red-600' : 'text-green-700'}>{Number(t.points) > 0 ? '+' : ''}{Number(t.points)}</span>
              </li>))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-xl font-semibold text-gray-900">{value}</p></div>
)
