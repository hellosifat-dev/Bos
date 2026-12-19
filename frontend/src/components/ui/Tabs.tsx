import { useRef, type KeyboardEvent } from 'react'
import { clsx } from 'clsx'

interface TabsProps<K extends string> {
  tabs: ReadonlyArray<readonly [K, string]>
  value: K
  onChange: (key: K) => void
  label: string
  /** id prefix; panels can use `${idPrefix}-panel` with aria-labelledby `${idPrefix}-tab-${key}`. */
  idPrefix?: string
  className?: string
}

/** Underlined tab strip with proper ARIA tab semantics and arrow-key navigation. */
export function Tabs<K extends string>({ tabs, value, onChange, label, idPrefix = 'tabs', className }: TabsProps<K>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const onKey = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    let next = -1
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next < 0) return
    e.preventDefault()
    onChange(tabs[next][0])
    refs.current[next]?.focus()
  }

  return (
    <div role="tablist" aria-label={label} className={clsx('flex flex-wrap gap-2 border-b border-gray-200', className)}>
      {tabs.map(([key, text], i) => {
        const selected = key === value
        return (
          <button
            key={key}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${key}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(key)}
            onKeyDown={onKey(i)}
            className={clsx(
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded-t',
              selected ? 'border-primary-600 text-primary-700' : 'border-transparent text-gray-500 hover:text-gray-700',
            )}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}
