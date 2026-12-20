import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, Copy, Plus, Save, Trash2 } from 'lucide-react'
import { isoDate, officeApi, type Shift } from '@/api/office'
import apiClient from '@/api/client'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage } from '@/utils/format'

const mondayOf = (d: Date) => { const m = new Date(d); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); m.setHours(0, 0, 0, 0); return m }

export function ShiftsPage() {
  const { can } = usePermission()
  const [tab, setTab] = useState<'roster' | 'shifts'>('roster')
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Shifts and roster</h1>
        <p className="text-sm text-gray-500">Plan who works which shift each day. Staff see their own shifts under My work.</p>
      </div>
      <Tabs label="Shift sections" value={tab} onChange={setTab} tabs={[['roster', 'Weekly roster'], ...(can('create', 'shifts') ? [['shifts', 'Shift times'] as const] : [])] as const} />
      {tab === 'roster' ? <RosterPanel /> : <ShiftTypesPanel />}
    </div>
  )
}

function RosterPanel() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [week, setWeek] = useState(() => mondayOf(new Date()))
  const [department, setDepartment] = useState('')
  const [edits, setEdits] = useState<Record<string, number | null>>({})
  const [copying, setCopying] = useState(false)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(week); d.setDate(d.getDate() + i); return isoDate(d) }), [week])
  const editable = can('edit', 'shifts') || can('create', 'shifts')

  const departments = useQuery({ queryKey: ['options', '/departments'], queryFn: () => apiClient.get('/departments', { params: { all: 1 } }).then((r) => r.data.data as Array<{ id: number; name: string }>) })
  const roster = useQuery({ queryKey: ['roster', days[0], department], queryFn: () => officeApi.roster({ from: days[0], to: days[6], department_id: department || undefined }) })
  const saved = useMemo(() => {
    const map: Record<string, number> = {}
    for (const a of roster.data?.assignments ?? []) map[`${a.employee_id}|${a.date}`] = a.shift_id
    return map
  }, [roster.data])
  const shiftById = useMemo(() => new Map((roster.data?.shifts ?? []).map((s) => [s.id, s])), [roster.data])
  const holidays = useMemo(() => new Map((roster.data?.holidays ?? []).map((h) => [h.date, h.name])), [roster.data])
  const changed = Object.keys(edits).filter((k) => (edits[k] ?? null) !== (saved[k] ?? null))

  const save = useMutation({
    mutationFn: () => officeApi.saveRoster(changed.map((k) => { const [e, d] = k.split('|'); return { employee_id: Number(e), date: d, shift_id: edits[k] ?? null } })),
    onSuccess: () => { toast.success('Roster saved.'); setEdits({}); qc.invalidateQueries({ queryKey: ['roster'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  const copy = useMutation({
    mutationFn: () => { const prev = new Date(week); prev.setDate(prev.getDate() - 7); return officeApi.copyWeek(isoDate(prev)) },
    onSuccess: () => { toast.success('Last week copied into this week.'); setCopying(false); setEdits({}); qc.invalidateQueries({ queryKey: ['roster'] }) },
    onError: (e) => { toast.error(getErrorMessage(e)); setCopying(false) },
  })
  const shiftWeek = (n: number) => {
    if (changed.length && !window.confirm('You have unsaved changes. Leave this week without saving?')) return
    const d = new Date(week); d.setDate(d.getDate() + n * 7); setWeek(d); setEdits({})
  }
  const value = (emp: number, date: string) => { const k = `${emp}|${date}`; return k in edits ? edits[k] : saved[k] ?? null }
  const todayIso = isoDate(new Date())

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label="Previous week" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => shiftWeek(-1)} />
          <h2 className="min-w-52 text-center font-semibold text-gray-900">
            {new Date(`${days[0]}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to {new Date(`${days[6]}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          </h2>
          <Button variant="ghost" size="sm" aria-label="Next week" icon={<ChevronRight className="h-4 w-4" />} onClick={() => shiftWeek(1)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48"><Select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}
                  options={[{ value: '', label: 'All departments' }, ...(departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))]} /></div>
          {editable && <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => setCopying(true)}>Copy last week</Button>}
          {editable && <Button icon={<Save className="h-4 w-4" />} disabled={!changed.length} loading={save.isPending} onClick={() => save.mutate()}>{changed.length ? `Save ${changed.length} change${changed.length > 1 ? 's' : ''}` : 'Saved'}</Button>}
        </div>
      </div>

      {roster.isLoading ? <PageSpinner /> : roster.error ? <ErrorState error={roster.error} title="Could not load the roster." onRetry={() => roster.refetch()} /> : (
        roster.data!.shifts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center text-sm text-gray-500">Set up your shift times first (for example Morning 9:00 to 17:00), then plan the week here.</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="sticky left-0 bg-gray-50 px-3 py-2.5 font-medium">Staff</th>
                  {days.map((d) => (
                    <th key={d} className={`px-2 py-2.5 font-medium ${d === todayIso ? 'text-primary-700' : ''}`}>
                      {new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
                      {holidays.get(d) && <span className="block truncate font-normal text-rose-600" title={holidays.get(d)}>{holidays.get(d)}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {roster.data!.employees.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-gray-500">No active staff in this view.</td></tr>}
                {roster.data!.employees.map((emp) => (
                  <tr key={emp.id}>
                    <td className="sticky left-0 bg-white px-3 py-2"><p className="font-medium text-gray-900">{emp.name}</p><p className="text-xs text-gray-500">{emp.department?.name ?? emp.employee_code}</p></td>
                    {days.map((d) => {
                      const v = value(emp.id, d)
                      const s = v ? shiftById.get(v) : undefined
                      const dirty = `${emp.id}|${d}` in edits && (edits[`${emp.id}|${d}`] ?? null) !== (saved[`${emp.id}|${d}`] ?? null)
                      return (
                        <td key={d} className={`px-1.5 py-1.5 ${holidays.has(d) ? 'bg-rose-50/40' : ''}`}>
                          {editable ? (
                            <select aria-label={`${emp.name} on ${d}`} value={v ?? ''} onChange={(e) => setEdits({ ...edits, [`${emp.id}|${d}`]: e.target.value ? Number(e.target.value) : null })}
                                    className={`w-full rounded-md border px-1.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500/30 ${dirty ? 'border-amber-400' : 'border-gray-200'}`}
                                    style={s ? { backgroundColor: `${s.color}1f`, borderLeft: `3px solid ${s.color}` } : undefined}>
                              <option value="">Off</option>
                              {roster.data!.shifts.map((sh) => <option key={sh.id} value={sh.id}>{sh.name}</option>)}
                            </select>
                          ) : s ? (
                            <span className="block rounded-md px-1.5 py-1 text-xs font-medium" style={{ backgroundColor: `${s.color}1f`, borderLeft: `3px solid ${s.color}` }}>{s.name}</span>
                          ) : <span className="block px-1.5 py-1 text-xs text-gray-400">Off</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {roster.data && roster.data.shifts.length > 0 && (
        <ul className="flex flex-wrap gap-3 text-xs text-gray-600">
          {roster.data.shifts.map((s) => <li key={s.id} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden />{s.name} {s.start_time} to {s.end_time}</li>)}
        </ul>
      )}
      <ConfirmDialog open={copying} onClose={() => setCopying(false)} onConfirm={() => copy.mutate()} loading={copy.isPending} title="Copy last week into this week?" confirmLabel="Copy week" variant="primary">
        Each person gets the same shift as on the same weekday last week. Holidays are skipped, and shifts already set this week are replaced.
      </ConfirmDialog>
    </div>
  )
}

function ShiftTypesPanel() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [form, setForm] = useState<{ shift?: Shift } | null>(null)
  const [removing, setRemoving] = useState<Shift | null>(null)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['shifts'], queryFn: () => officeApi.shifts() })
  const remove = useMutation({
    mutationFn: (id: number) => officeApi.deleteShift(id),
    onSuccess: () => { toast.success('Shift deleted.'); setRemoving(null); qc.invalidateQueries({ queryKey: ['shifts'] }); qc.invalidateQueries({ queryKey: ['roster'] }) },
    onError: (e) => toast.error(getErrorMessage(e)),
  })
  if (isLoading) return <PageSpinner />
  if (error) return <ErrorState error={error} title="Could not load shifts." onRetry={() => refetch()} />
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({})}>New shift</Button></div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data!.length === 0 && <li className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-10 text-center text-sm text-gray-500 sm:col-span-2 lg:col-span-3">No shifts yet.</li>}
        {data!.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-4" style={{ borderLeft: `4px solid ${s.color}` }}>
            <div className="flex-1">
              <p className="font-semibold text-gray-900">{s.name}</p>
              <p className="text-sm tabular-nums text-gray-600">{s.start_time} to {s.end_time}{s.break_minutes ? `, ${s.break_minutes} min break` : ''}</p>
            </div>
            {can('edit', 'shifts') && <Button variant="ghost" size="sm" onClick={() => setForm({ shift: s })}>Edit</Button>}
            {can('delete', 'shifts') && <Button variant="ghost" size="sm" aria-label={`Delete ${s.name}`} icon={<Trash2 className="h-4 w-4" />} onClick={() => setRemoving(s)} />}
          </li>
        ))}
      </ul>
      <ShiftFormModal open={!!form} onClose={() => setForm(null)} shift={form?.shift} />
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} loading={remove.isPending} title={`Delete the ${removing?.name ?? ''} shift?`} confirmLabel="Delete shift">
        It is taken off every roster day it was planned on.
      </ConfirmDialog>
    </div>
  )
}

const SHIFT_COLORS = ['#2563eb', '#0d9488', '#ca8a04', '#9333ea', '#dc2626', '#475569']

function ShiftFormModal({ open, onClose, shift }: { open: boolean; onClose: () => void; shift?: Shift }) {
  const qc = useQueryClient()
  const blank = { name: '', start_time: '09:00', end_time: '17:00', break_minutes: '60', color: SHIFT_COLORS[0] }
  const [f, setF] = useState(blank)
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) setF(shift ? { name: shift.name, start_time: shift.start_time, end_time: shift.end_time, break_minutes: String(shift.break_minutes), color: shift.color } : blank)
  }
  const save = useMutation({
    mutationFn: () => officeApi.saveShift({ ...f, break_minutes: Number(f.break_minutes) || 0 }, shift?.id),
    onSuccess: () => { toast.success(shift ? 'Shift saved.' : 'Shift added.'); qc.invalidateQueries({ queryKey: ['shifts'] }); qc.invalidateQueries({ queryKey: ['roster'] }); onClose() },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open={open} onClose={onClose} title={shift ? 'Edit shift' : 'New shift'}
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>{shift ? 'Save shift' : 'Add shift'}</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2"><Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Morning" autoFocus /></div>
        <Input label="Starts" type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} />
        <Input label="Ends" type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} hint="An end before the start runs past midnight." />
        <Input label="Break (minutes)" type="number" min="0" max="240" value={f.break_minutes} onChange={(e) => setF({ ...f, break_minutes: e.target.value })} />
        <fieldset>
          <legend className="mb-1.5 block text-sm font-medium text-gray-700">Colour</legend>
          <div className="flex gap-2">
            {SHIFT_COLORS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={f.color === c} onClick={() => setF({ ...f, color: c })} className={`h-7 w-7 rounded-full ring-offset-2 ${f.color === c ? 'ring-2 ring-gray-900' : ''}`} style={{ backgroundColor: c }} />)}
          </div>
        </fieldset>
      </div>
    </Modal>
  )
}
