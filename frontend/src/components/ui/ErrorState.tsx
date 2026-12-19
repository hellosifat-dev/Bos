import { AlertTriangle, RotateCw } from 'lucide-react'
import { clsx } from 'clsx'
import { getErrorMessage } from '@/utils/format'
import { Button } from './Button'

interface ErrorStateProps {
  error?: unknown
  /** Overrides the message derived from `error`. */
  message?: string
  title?: string
  onRetry?: () => void
  retrying?: boolean
  compact?: boolean
  className?: string
}

/** Failed-fetch placeholder with an optional retry, used instead of empty lists / endless spinners. */
export function ErrorState({ error, message, title = 'Could not load this data.', onRetry, retrying, compact, className }: ErrorStateProps) {
  const detail = message ?? (error ? getErrorMessage(error, 'Please check your connection and try again.') : undefined)
  return (
    <div role="alert" className={clsx(
      'flex flex-col items-center justify-center gap-3 text-center',
      compact ? 'py-6' : 'rounded-xl border border-red-100 bg-red-50/50 px-6 py-12',
      className,
    )}>
      <AlertTriangle className="h-8 w-8 text-red-400" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        {detail && <p className="mt-1 text-sm text-gray-500">{detail}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={<RotateCw className="h-3.5 w-3.5" />} loading={retrying} onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}
