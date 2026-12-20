import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Download, Send } from 'lucide-react'
import { downloadCsv, marketingApi, type Campaign } from '@/api/crm'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ResourcePage } from '@/components/resource/ResourcePage'
import { usePermission } from '@/hooks/usePermission'
import { formatDateTime, getErrorMessage } from '@/utils/format'

const channels = [{ value: 'sms', label: 'SMS' }, { value: 'email', label: 'Email' }, { value: 'social', label: 'Social media' }, { value: 'other', label: 'Other' }]

export function CampaignsPage() {
  const qc = useQueryClient()
  const { can } = usePermission()
  const [sending, setSending] = useState<Campaign | null>(null)
  const send = useMutation({
    mutationFn: (c: Campaign) => marketingApi.sendCampaign(c.id),
    onSuccess: async (r, c) => {
      toast.success(r.message)
      qc.invalidateQueries({ queryKey: ['/campaigns'] })
      setSending(null)
      await downloadCsv(`/campaigns/${c.id}/audience`, `${c.name}.csv`).catch(() => undefined)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })
  return (
    <>
      <ResourcePage<Campaign>
        title="Campaigns" subtitle="Plan a message to a customer list. Marking it sent saves who got it and downloads their numbers for your SMS or email tool."
        endpoint="/campaigns" module="marketing" singular="campaign" searchPlaceholder="Search campaigns…"
        columns={[
          { key: 'name', header: 'Campaign', cell: (c) => <div><p className="font-medium">{c.name}</p><p className="max-w-xs truncate text-xs text-gray-500">{c.message ?? ''}</p></div> },
          { key: 'channel', header: 'Channel', cell: (c) => channels.find((x) => x.value === c.channel)?.label ?? c.channel },
          { key: 'segment', header: 'To', cell: (c) => c.segment?.name ?? 'Every customer' },
          { key: 'audience', header: 'People', align: 'right' },
          { key: 'coupon', header: 'Coupon', cell: (c) => (c.coupon ? <span><span className="font-mono">{c.coupon.code}</span> <span className="text-xs text-gray-500">used {c.coupon.used_count}×</span></span> : '—') },
          { key: 'status', header: 'Status', cell: (c) => (c.status === 'sent' ? <Badge variant="success">Sent {c.sent_at ? formatDateTime(c.sent_at) : ''}</Badge> : <Badge>Draft</Badge>) },
        ]}
        canEdit={(c) => c.status === 'draft'}
        canDelete={(c) => c.status === 'draft'}
        rowActions={(c) => c.status === 'draft' ? (can('edit', 'marketing') && (
          <Button variant="ghost" size="sm" aria-label={`Send ${c.name}`} title="Mark as sent" onClick={() => setSending(c)}><Send className="h-4 w-4" /></Button>
        )) : (
          <Button variant="ghost" size="sm" aria-label={`Download people for ${c.name}`} title="Download the list" onClick={() => downloadCsv(`/campaigns/${c.id}/audience`, `${c.name}.csv`).catch((e) => toast.error(getErrorMessage(e)))}><Download className="h-4 w-4" /></Button>
        )}
        fields={[
          { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Eid offer to VIPs' },
          { name: 'channel', label: 'Channel', type: 'select', defaultValue: 'sms', options: channels },
          { name: 'segment_id', label: 'Send to', type: 'select', optionsFrom: { endpoint: '/segments' }, placeholder: 'Every customer' },
          { name: 'coupon_id', label: 'Coupon to include', type: 'select', optionsFrom: { endpoint: '/coupons', label: (r) => String(r.code) } },
          { name: 'message', label: 'Message', type: 'textarea', span: 2, placeholder: 'Eid Mubarak! 10% off this week with code EID10.' },
        ]}
      />
      <ConfirmDialog open={!!sending} onClose={() => setSending(null)} title={`Mark "${sending?.name}" as sent?`} confirmLabel="Mark sent and download"
                     loading={send.isPending} onConfirm={() => sending && send.mutate(sending)}>
        This saves the list of {sending?.audience ?? 0} people and downloads it. Send the message from your SMS or email tool.
      </ConfirmDialog>
    </>
  )
}
