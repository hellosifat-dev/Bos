import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/stores/authStore'
import { PageSpinner } from '@/components/ui/Spinner'
import { authApi } from '@/api/auth'
import { businessApi } from '@/api/business'
import { switchBusinessContext } from '@/lib/session'
import { hasPermission } from '@/utils/permissions'
import { NotAllowed } from '@/components/errors/NotAllowed'

/**
 * Top-level guard for /app. Never trusts the persisted `isAuthenticated` alone:
 * it validates the token with GET /auth/me (sent with X-Business-ID) and replaces
 * the persisted user + permissions. The query key contains the token and business id,
 * so it re-runs after login, business switch and business creation.
 * A 401 is handled by the API client (session cleared, redirect to /login).
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const location        = useLocation()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const token           = useAuthStore((s) => s.token)
  const businessId      = useAuthStore((s) => s.currentBusiness?.id ?? null)
  const setUser         = useAuthStore((s) => s.setUser)
  const setPermissions  = useAuthStore((s) => s.setPermissions)
  // State, not a ref: marking the token as checked must re-render, or a page reload stays on the spinner.
  const [validatedFor, setValidatedFor] = useState<string | null>(null)
  const autoPicked      = useRef<string | null>(null)
  const [picking, setPicking] = useState(false)

  const { data, isPending, isSuccess } = useQuery({
    queryKey: ['auth-me', token, businessId],
    queryFn:  () => authApi.me().then((r) => r.data.data),
    enabled:  !!token && isAuthenticated,
    retry:    false,
    staleTime: 5 * 60_000,
  })

  useEffect(() => {
    if (!data) return
    const { permissions, ...user } = data
    setUser(user)
    if (!businessId) setPermissions([])
    else if (Array.isArray(permissions)) setPermissions(permissions)
    setValidatedFor(token)
  }, [data, businessId, token, setUser, setPermissions])

  // Signed in without an active business: open the first one (the main business); the header switcher changes it.
  useEffect(() => {
    if (!isSuccess || businessId || !token || autoPicked.current === token) return
    autoPicked.current = token
    setPicking(true)
    void (async () => {
      try {
        const list = await businessApi.list({ per_page: 50 })
        const items = [...(list.data.data ?? [])].sort((a, b) => Number(a.id) - Number(b.id))
        if (items.length === 0 || useAuthStore.getState().currentBusiness) return
        const res = await businessApi.switch(String(items[0].id))
        if (!useAuthStore.getState().currentBusiness) {
          switchBusinessContext(res.data.data.business, res.data.data.permissions)
        }
      } catch { /* the dashboard asks the user to pick a business */ }
      finally { setPicking(false) }
    })()
  }, [isSuccess, businessId, token])

  if (!isAuthenticated || !token) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }
  // Spinner only for the first validation of this token, not on every business switch.
  const firstCheck = validatedFor !== token
  if (firstCheck && (isPending || !!data || picking)) return <PageSpinner />
  if (picking) return <PageSpinner />

  return <>{children}</>
}

interface PrivateRouteProps {
  children: React.ReactNode
  /** If set, user must have this permission slug (module.action) to view. */
  permission?: string
}

/** Per-route guard (the session itself is validated once by AuthGate). */
export function PrivateRoute({ children, permission }: PrivateRouteProps) {
  const location        = useLocation()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const permissions     = useAuthStore((s) => s.permissions)

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }
  if (permission && !hasPermission(permissions, permission)) {
    return <NotAllowed />
  }
  return <>{children}</>
}
