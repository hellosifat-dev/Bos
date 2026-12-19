import { useCallback, type ReactNode } from 'react'
import { useAuthStore } from '@/stores/authStore'
import { hasPermission } from '@/utils/permissions'

/**
 * Check the current user's permissions in the active business.
 * Usage: const { can } = usePermission()
 *        can('products.create')         // slug form
 *        can('create', 'products')      // action + module form
 * `*` and `module.*` wildcards are honoured.
 */
export function usePermission() {
  const permissions = useAuthStore((s) => s.permissions)

  const can = useCallback((actionOrSlug: string, module?: string): boolean =>
    hasPermission(permissions, module ? `${module}.${actionOrSlug}` : actionOrSlug),
  [permissions])

  const canAny = (actions: string[], module: string): boolean => actions.some((a) => can(a, module))
  const canAll = (actions: string[], module: string): boolean => actions.every((a) => can(a, module))

  return { can, canAny, canAll, permissions }
}

// ─── Component helper ──────────────────────────────────────────────────────────
interface PermissionGateProps {
  /** Either a full slug (`orders.create`) or an action used with `module`. */
  action: string
  module?: string
  children: ReactNode
  fallback?: ReactNode
}

export function PermissionGate({ action, module, children, fallback = null }: PermissionGateProps) {
  const { can } = usePermission()
  return can(action, module) ? <>{children}</> : <>{fallback}</>
}
