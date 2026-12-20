import { Badge } from '@/components/ui/Badge'
import type { BillStatus, PoStatus } from '@/api/purchasing'

const poVariant: Record<PoStatus, 'default' | 'success' | 'danger' | 'warning' | 'info'> = {
  pending: 'warning', approved: 'info', partial: 'info', received: 'success', rejected: 'danger', cancelled: 'default',
}
const poLabel: Record<PoStatus, string> = {
  pending: 'Waiting for approval', approved: 'Approved', partial: 'Partly received', received: 'Received', rejected: 'Rejected', cancelled: 'Cancelled',
}
const billVariant: Record<BillStatus, 'success' | 'danger' | 'warning'> = { unpaid: 'danger', partial: 'warning', paid: 'success' }
const billLabel: Record<BillStatus, string> = { unpaid: 'Unpaid', partial: 'Part paid', paid: 'Paid' }

export const PoStatusBadge = ({ status }: { status: PoStatus }) => <Badge variant={poVariant[status]}>{poLabel[status]}</Badge>
export const BillStatusBadge = ({ status }: { status: BillStatus }) => <Badge variant={billVariant[status]}>{billLabel[status]}</Badge>

export const isOverdue = (b: { status: BillStatus; due_date: string }) =>
  b.status !== 'paid' && b.due_date.slice(0, 10) < new Date().toISOString().slice(0, 10)

export const qty = (v: string | number) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })
