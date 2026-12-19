import type { Location } from 'react-router-dom'

const DEFAULT_TARGET = '/app/dashboard'

/** Only allow in-app paths (no protocol-relative or external URLs). */
export function safeRedirect(target: unknown, fallback = DEFAULT_TARGET): string {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) return fallback
  if (!target.startsWith('/app')) return fallback
  return target
}

type FromState = { from?: string | Pick<Location, 'pathname' | 'search' | 'hash'> } | null | undefined

/** Where to go after signing in: `state.from` (string or Location) or `?from=`, validated. */
export function redirectTarget(location: Pick<Location, 'state' | 'search'>): string {
  const state = location.state as FromState
  const from = state?.from
  if (typeof from === 'string') return safeRedirect(from)
  if (from && typeof from === 'object') return safeRedirect(`${from.pathname ?? ''}${from.search ?? ''}${from.hash ?? ''}`)
  const q = new URLSearchParams(location.search).get('from')
  return safeRedirect(q)
}
