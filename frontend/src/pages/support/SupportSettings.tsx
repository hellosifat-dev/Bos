import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { personName, supportApi, ticketPriorities, type TicketCategory, type TicketPriority } from '@/api/support'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { PageSpinner } from '@/components/ui/Spinner'
import { getErrorMessage } from '@/utils/format'
import { PersonSelect, useTeam } from '../office/officeUi'

/** Answer-by hours per priority, and the categories with their own hours and person. */
export function SupportSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const team = useTeam()
  const { data, isLoading } = useQuery({ queryKey: ['support-settings'], queryFn: supportApi.settings, enabled: open })
  const [hours, setHours] = useState<Record<TicketPriority, string>>({ urgent: '', high: '', normal: '', low: '' })
  const [editing, setEditing] = useState<Partial<TicketCategory> | null>(null)

  useEffect(() => {
    if (data) setHours(Object.fromEntries(Object.entries(data.sla_hours).map(([k, v]) => [k, String(v)])) as Record<TicketPriority, string>)
  }, [data])

  const refresh = () => { qc.invalidateQueries({ queryKey: ['support-settings'] }); qc.invalidateQueries({ queryKey: ['ticket-categories'] }) }
  const onErr = (e: unknown) => toast.error(getErrorMessage(e))
  const saveHours = useMutation({
    mutationFn: () => supportApi.saveSla(Object.fromEntries(Object.entries(hours).map(([k, v]) => [k, Number(v)])) as Record<TicketPriority, number>),
    onSuccess: (r) => { toast.success(r.message); refresh() }, onError: onErr,
  })
  const saveCat = useMutation({
    mutationFn: (c: Partial<TicketCategory>) => supportApi.saveCategory({
      name: c.name?.trim(), internal: !!c.internal, sla_hours: c.sla_hours || null, default_assignee_id: c.default_assignee_id ?? null,
    }, c.id),
    onSuccess: () => { setEditing(null); refresh() }, onError: onErr,
  })
  const dropCat = useMutation({ mutationFn: (id: number) => supportApi.deleteCategory(id), onSuccess: refresh, onError: onErr })
  const hoursValid = Object.values(hours).every((v) => Number(v) >= 1)

  return (
    <Modal open={open} onClose={onClose} title="Desk settings" subtitle="How fast tickets must be resolved, and how they are sorted." size="xl"
           footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {isLoading || !data ? <PageSpinner /> : (
        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-semibold text-gray-900">Answer-by times</h3>
            <p className="mb-3 text-sm text-gray-500">Hours from opening until a ticket should be resolved. A category's own hours win over these.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ticketPriorities.map((p) => (
                <Input key={p.value} label={`${p.label} (hours)`} type="number" min={1} value={hours[p.value]}
                       onChange={(e) => setHours({ ...hours, [p.value]: e.target.value })} />
              ))}
            </div>
            <div className="mt-3 flex justify-end"><Button size="sm" disabled={!hoursValid} loading={saveHours.isPending} onClick={() => saveHours.mutate()}>Save times</Button></div>
          </section>

          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">Categories</h3>
                <p className="text-sm text-gray-500">Staff categories show up when people ask for help under My work.</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ name: '', internal: false })}>Add category</Button>
            </div>

            {editing && (
              <div className="mb-3 grid grid-cols-1 gap-3 rounded-lg border border-primary-200 bg-primary-50/40 p-3 sm:grid-cols-2">
                <Input label="Name *" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Delivery, IT help" autoFocus />
                <Input label="Own answer-by hours" type="number" min={1} value={editing.sla_hours ?? ''} hint="Leave empty to follow the priority"
                       onChange={(e) => setEditing({ ...editing, sla_hours: e.target.value ? Number(e.target.value) : null })} />
                <PersonSelect label="New tickets go to" value={editing.default_assignee_id} onChange={(v) => setEditing({ ...editing, default_assignee_id: v })} team={team} placeholder="Nobody (team picks up)" />
                <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700">
                  <input type="checkbox" checked={!!editing.internal} onChange={(e) => setEditing({ ...editing, internal: e.target.checked })} className="h-4 w-4 rounded border-gray-300 text-primary-600" />
                  For staff requests
                </label>
                <div className="flex justify-end gap-2 sm:col-span-2">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button size="sm" disabled={!editing.name?.trim()} loading={saveCat.isPending} onClick={() => saveCat.mutate(editing)}>{editing.id ? 'Save category' : 'Add category'}</Button>
                </div>
              </div>
            )}

            {data.categories.length === 0 ? <p className="rounded-lg border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">No categories yet. Tickets work without them.</p> : (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {data.categories.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900">{c.name}{c.internal && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-600">Staff</span>}</p>
                      <p className="text-xs text-gray-500">{c.sla_hours ? `${c.sla_hours} hours` : 'Follows priority'} · {c.default_assignee ? `goes to ${personName(c.default_assignee)}` : 'team picks up'}</p>
                    </div>
                    <Button size="sm" variant="ghost" aria-label={`Edit ${c.name}`} icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(c)} />
                    <Button size="sm" variant="ghost" aria-label={`Delete ${c.name}`} icon={<Trash2 className="h-4 w-4" />} loading={dropCat.isPending && dropCat.variables === c.id} onClick={() => dropCat.mutate(c.id)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  )
}
