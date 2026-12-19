import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions, Field, Label,
} from '@headlessui/react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { clsx } from 'clsx'
import { apiClient } from '@/api/client'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { Spinner } from './Spinner'

interface Identified { id: string | number }

interface AsyncComboboxProps<T extends Identified> {
  /** List endpoint supporting `search` + `per_page`, e.g. `/customers`. */
  endpoint: string
  value: T | null
  onChange: (value: T | null) => void
  getLabel: (item: T) => string
  getDescription?: (item: T) => string | undefined
  label?: string
  /** Required when there is no visible label. */
  ariaLabel?: string
  placeholder?: string
  /** Shown as the first option and selects `null` (e.g. "Walk-in customer"). */
  nullLabel?: string
  params?: Record<string, unknown>
  disabled?: boolean
  error?: string
  className?: string
}

/**
 * Searchable select that asks the API (`?search=`) instead of loading every row with `?all=1`.
 * The selected item is held by the parent, so its label is known without an extra request.
 */
export function AsyncCombobox<T extends Identified>({
  endpoint, value, onChange, getLabel, getDescription, label, ariaLabel, placeholder = 'Search…',
  nullLabel, params, disabled, error, className,
}: AsyncComboboxProps<T>) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(false)
  const search = useDebouncedValue(query.trim(), 250)

  const { data = [], isFetching, isError } = useQuery({
    queryKey: ['combobox', endpoint, params ?? null, search],
    queryFn: () => apiClient.get(endpoint, { params: { ...params, search: search || undefined, per_page: 20 } })
      .then((r) => (r.data?.data ?? []) as T[]),
    enabled: active && !disabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  return (
    <Field className={clsx('w-full', className)} disabled={disabled}>
      {label && <Label className="mb-1 block text-sm font-medium text-gray-700">{label}</Label>}
      <Combobox<T | null>
        value={value}
        by={(a, b) => (a?.id ?? null) === (b?.id ?? null)}
        onChange={(v) => { onChange(v ?? null); setQuery('') }}
        onClose={() => setQuery('')}
        immediate
      >
        <div className="relative">
          <ComboboxInput
            aria-label={label ? undefined : ariaLabel}
            aria-invalid={error ? true : undefined}
            className={clsx(
              'block w-full rounded-lg border bg-white py-2 pl-3 pr-9 text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:ring-1',
              'disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed',
              error ? 'border-red-400 focus:border-red-500 focus:ring-red-500' : 'border-gray-300 focus:border-primary-500 focus:ring-primary-500',
            )}
            placeholder={value ? undefined : (nullLabel ?? placeholder)}
            displayValue={(v: T | null) => (v ? getLabel(v) : '')}
            onFocus={() => setActive(true)}
            onChange={(e) => { setActive(true); setQuery(e.target.value) }}
            autoComplete="off"
          />
          <ComboboxButton className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-gray-400" aria-label="Show options"
                          onClick={() => setActive(true)}>
            {isFetching ? <Spinner size="xs" /> : <ChevronsUpDown className="h-4 w-4" aria-hidden="true" />}
          </ComboboxButton>
        </div>
        <ComboboxOptions
          anchor="bottom start"
          className="z-50 mt-1 max-h-64 w-[var(--input-width)] overflow-auto rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg empty:invisible [--anchor-gap:4px]"
        >
          {nullLabel && !query && (
            <ComboboxOption value={null} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-gray-600 data-[focus]:bg-primary-50">
              <span className="w-4">{!value && <Check className="h-4 w-4 text-primary-600" aria-hidden="true" />}</span>
              {nullLabel}
            </ComboboxOption>
          )}
          {data.map((item) => {
            const desc = getDescription?.(item)
            return (
              <ComboboxOption key={item.id} value={item}
                              className="flex cursor-pointer items-start gap-2 px-3 py-2 text-gray-800 data-[focus]:bg-primary-50">
                {({ selected }) => (
                  <>
                    <span className="w-4 pt-0.5">{selected && <Check className="h-4 w-4 text-primary-600" aria-hidden="true" />}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{getLabel(item)}</span>
                      {desc && <span className="block truncate text-xs text-gray-500">{desc}</span>}
                    </span>
                  </>
                )}
              </ComboboxOption>
            )
          })}
          {active && !isFetching && data.length === 0 && (
            <div className="px-3 py-2 text-gray-500">{isError ? 'Could not load options.' : query ? 'No matches.' : 'Type to search.'}</div>
          )}
        </ComboboxOptions>
      </Combobox>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </Field>
  )
}
