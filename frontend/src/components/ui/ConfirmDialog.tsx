import type { ReactNode } from 'react'
import { Modal } from './Modal'
import { Button } from './Button'

interface ConfirmDialogProps {
  open: boolean
  title: string
  children?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'primary'
  loading?: boolean
  onConfirm: () => void
  onClose: () => void
}

/** Small yes/no modal for destructive or irreversible actions. */
export function ConfirmDialog({
  open, title, children, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  variant = 'danger', loading, onConfirm, onClose,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={() => { if (!loading) onClose() }} title={title} size="sm"
           footer={
             <div className="flex justify-end gap-2">
               <Button variant="secondary" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
               <Button variant={variant} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
             </div>
           }>
      <div className="text-sm text-gray-600">{children}</div>
    </Modal>
  )
}
