import { Fragment, useEffect, useMemo, useState } from 'react'
import { Dialog, Transition } from '@headlessui/react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search, CornerDownLeft } from 'lucide-react'
import { clsx } from 'clsx'
import { searchApi } from '@/api/superapp'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useAuthStore } from '@/stores/authStore'
import { hasPermission } from '@/utils/permissions'
import { navItems, type NavItem } from './Sidebar'

const OPEN_EVENT = 'bos:command-palette'

/** Open the search palette from anywhere (also Ctrl+K / Cmd+K). */
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT))

interface Row { key: string; group: string; title: string; subtitle?: string | null; link: string }

function flatPages(items: NavItem[], permissions: string[], parent?: string): Row[] {
  return items.flatMap((i) => {
    if (i.children) return flatPages(i.children, permissions, i.label)
    if (!i.href || (i.module && !hasPermission(permissions, `${i.module}.view`))) return []
    return [{ key: `page-${i.href}`, group: 'Go to', title: i.label, subtitle: parent, link: i.href }]
  })
}

/**
 * Ctrl+K: jump to any page the person can open, or find a customer, product,
 * order or employee by name, phone, SKU or number.
 */
export function CommandPalette() {
  const navigate = useNavigate()
  const permissions = useAuthStore((s) => s.permissions)
  const businessId = useAuthStore((s) => s.currentBusiness?.id)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const term = useDebouncedValue(q.trim(), 200)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o) }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_EVENT, onOpen) }
  }, [])

  const { data: hits = [], isFetching } = useQuery({
    queryKey: ['search', businessId, term],
    queryFn: () => searchApi.query(term),
    enabled: open && !!businessId && term.length >= 2,
    staleTime: 30_000,
  })

  const rows: Row[] = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const pages = flatPages(navItems, permissions).filter((p) => !needle || p.title.toLowerCase().includes(needle) || p.subtitle?.toLowerCase().includes(needle))
    const found = term.length >= 2 ? hits.map((h, i) => ({ key: `hit-${i}`, group: h.type, title: h.title, subtitle: h.subtitle, link: h.link })) : []
    return [...found, ...pages.slice(0, needle ? 8 : 6)]
  }, [q, term, hits, permissions])

  useEffect(() => setActive(0), [q, hits])

  const close = () => { setOpen(false); setQ('') }
  const go = (r?: Row) => { if (!r) return; close(); navigate(r.link) }

  return (
    <Transition show={open} as={Fragment} afterLeave={() => setQ('')}>
      <Dialog as="div" className="relative z-50" onClose={close}>
        <Transition.Child as={Fragment} enter="ease-out duration-150" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-100" leaveFrom="opacity-100" leaveTo="opacity-0">
          <div className="fixed inset-0 bg-black/40" />
        </Transition.Child>
        <div className="fixed inset-0 overflow-y-auto p-4 pt-[12vh]">
          <Transition.Child as={Fragment} enter="ease-out duration-150" enterFrom="opacity-0 scale-95" enterTo="opacity-100 scale-100" leave="ease-in duration-100" leaveFrom="opacity-100 scale-100" leaveTo="opacity-0 scale-95">
            <Dialog.Panel className="mx-auto max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-black/5">
              <Dialog.Title className="sr-only">Search</Dialog.Title>
              <div className="flex items-center gap-3 border-b border-gray-100 px-4">
                <Search className="h-5 w-5 text-gray-400" aria-hidden="true" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)) }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
                    if (e.key === 'Enter') { e.preventDefault(); go(rows[active]) }
                  }}
                  placeholder="Search or jump to a page…"
                  aria-label="Search"
                  role="combobox"
                  aria-expanded={rows.length > 0}
                  aria-controls="command-results"
                  aria-activedescendant={rows[active] ? `cmd-${rows[active].key}` : undefined}
                  className="h-12 flex-1 border-0 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0"
                />
                {isFetching && <span className="text-xs text-gray-400">Searching…</span>}
              </div>
              <ul id="command-results" role="listbox" className="max-h-80 overflow-y-auto py-2">
                {rows.length === 0 && (
                  <li className="px-4 py-6 text-center text-sm text-gray-500">
                    {term.length >= 2 ? `Nothing matches “${term}”.` : 'Type at least two letters to search.'}
                  </li>
                )}
                {rows.map((r, i) => (
                  <li
                    key={r.key}
                    id={`cmd-${r.key}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(r)}
                    className={clsx('flex cursor-pointer items-center gap-3 px-4 py-2', i === active ? 'bg-primary-50' : '')}
                  >
                    <span className="w-20 flex-shrink-0 text-xs text-gray-400">{r.group}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-900">{r.title}</span>
                      {r.subtitle && <span className="block truncate text-xs text-gray-500">{r.subtitle}</span>}
                    </span>
                    {i === active && <CornerDownLeft className="h-4 w-4 text-gray-400" aria-hidden="true" />}
                  </li>
                ))}
              </ul>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  )
}
