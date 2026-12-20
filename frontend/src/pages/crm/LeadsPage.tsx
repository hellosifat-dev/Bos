import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { UserCheck } from 'lucide-react'
import { crmApi, leadSources, personName, type Lead } from '@/api/crm'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { ResourcePage } from '@/components/resource/ResourcePage'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage, money } from '@/utils/format'
import { LeadStatusBadge } from './crmUi'

const sourceLabel = (v?: string) => leadSources.find((s) => s.value === v)?.label ?? '—'

export function LeadsPage() {
  const { can } = usePermission()
  const [converting, setConverting] = useState<Lead | null>(null)
  return (
    <>
      <ResourcePage<Lead>
        title="Leads" subtitle="People who might buy. Qualify them, then turn them into customers with a deal."
        endpoint="/leads" module="crm" singular="lead" searchPlaceholder="Search name, company, phone…"
        columns={[
          { key: 'name', header: 'Lead', cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-gray-500">{r.company ?? r.email ?? ''}</p></div> },
          { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—' },
          { key: 'source', header: 'Came from', cell: (r) => sourceLabel(r.source) },
          { key: 'estimated_value', header: 'Worth', align: 'right', cell: (r) => (r.estimated_value ? money(r.estimated_value) : '—') },
          { key: 'owner', header: 'Owner', cell: (r) => personName(r.owner) || '—' },
          { key: 'status', header: 'Status', cell: (r) => <LeadStatusBadge status={r.status} /> },
        ]}
        canEdit={(r) => r.status !== 'converted'}
        canDelete={(r) => r.status !== 'converted'}
        rowActions={(r) => r.status !== 'converted' && r.status !== 'lost' && can('edit', 'crm') ? (
          <Button variant="ghost" size="sm" aria-label={`Make ${r.name} a customer`} title="Make a customer" onClick={() => setConverting(r)}>
            <UserCheck className="h-4 w-4" />
          </Button>
        ) : null}
        fields={[
          { name: 'name', label: 'Name', required: true },
          { name: 'company', label: 'Company' },
          { name: 'phone', label: 'Phone' },
          { name: 'email', label: 'Email', type: 'email' },
          { name: 'source', label: 'Came from', type: 'select', options: leadSources },
          { name: 'estimated_value', label: 'Could be worth', type: 'number', step: '0.01' },
          { name: 'status', label: 'Status', type: 'select', defaultValue: 'new',
            options: [{ value: 'new', label: 'New' }, { value: 'contacted', label: 'Contacted' }, { value: 'qualified', label: 'Qualified' }, { value: 'lost', label: 'Lost' }] },
          { name: 'notes', label: 'Notes', type: 'textarea', span: 2 },
        ]}
      />
      {converting && <ConvertModal lead={converting} onClose={() => setConverting(null)} />}
    </>
  )
}

function ConvertModal({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [withDeal, setWithDeal] = useState(true)
  const [title, setTitle] = useState(`${lead.company || lead.name} deal`)
  const [value, setValue] = useState(lead.estimated_value ?? '')
  const convert = useMutation({
    mutationFn: () => crmApi.convertLead(lead.id, { create_deal: withDeal, deal: withDeal ? { title, value: Number(value) || 0 } : undefined }),
    onSuccess: (r) => {
      toast.success(r.message)
      qc.invalidateQueries({ queryKey: ['/leads'] })
      onClose()
      navigate(r.data.deal ? `/app/crm/deals/${r.data.deal.id}` : `/app/customers/${r.data.customer.id}`)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <Modal open onClose={onClose} title={`Make ${lead.name} a customer`} subtitle="Their follow-ups move with them."
           footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={convert.isPending} onClick={() => convert.mutate()}>Make customer</Button></>}>
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="rounded border-gray-300" checked={withDeal} onChange={(e) => setWithDeal(e.target.checked)} /> Open a deal for them too</label>
        {withDeal && <>
          <Input label="Deal" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input label="Value" type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
        </>}
      </div>
    </Modal>
  )
}
