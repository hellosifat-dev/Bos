import { Check } from 'lucide-react'
import { clsx } from 'clsx'
import type { BusinessType } from '@/types'
import { businessTypeOptions } from './options'

interface Props {
  value: BusinessType[]
  onChange: (types: BusinessType[]) => void
  error?: string
  /** Visible label; the group is named by it for screen readers. */
  label?: string
}

/**
 * Pick one or more business types. The first one picked is the primary type;
 * every type switches on the apps that kind of business needs.
 */
export function BusinessTypePicker({ value, onChange, error, label = 'What kind of business is it?' }: Props) {
  const toggle = (type: BusinessType) =>
    onChange(value.includes(type) ? value.filter((t) => t !== type) : [...value, type])

  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700">
        {label} <span className="text-red-500" aria-hidden="true">*</span>
      </legend>
      <p className="mt-0.5 text-xs text-gray-500">Pick every type that fits. You can change this later in Settings, Apps.</p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {businessTypeOptions.map((o) => {
          const on = value.includes(o.value)
          const primary = value[0] === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(o.value)}
              className={clsx(
                'flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
                on ? 'border-primary-500 bg-primary-50' : 'border-gray-200 bg-white hover:border-gray-300',
              )}
            >
              <span
                className={clsx(
                  'mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border',
                  on ? 'border-primary-600 bg-primary-600 text-white' : 'border-gray-300',
                )}
                aria-hidden="true"
              >
                {on && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900">
                  {o.label}
                  {primary && value.length > 1 && <span className="ml-2 text-xs font-normal text-primary-700">main</span>}
                </span>
                <span className="block text-xs text-gray-500">{o.hint}</span>
              </span>
            </button>
          )
        })}
      </div>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </fieldset>
  )
}
