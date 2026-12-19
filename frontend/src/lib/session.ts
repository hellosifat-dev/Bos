import { AUTH_STORAGE_KEY, initialAuthState, useAuthStore } from '@/stores/authStore'
import type { Business } from '@/types'
import { queryClient } from './queryClient'

/** Keys written by older builds that duplicated the persisted store. */
const LEGACY_KEYS = ['bos_token', 'bos_tenant_id', 'bos_business_id', 'bos_branch_id']

/** One-time cleanup of the old duplicate localStorage keys. Safe to call repeatedly. */
export function removeLegacyKeys() {
  try {
    LEGACY_KEYS.forEach((k) => localStorage.removeItem(k))
  } catch { /* storage unavailable */ }
}

/**
 * Forget everything about the signed-in user: store state, persisted storage,
 * legacy keys and every cached query (so the next user never sees stale data).
 */
export function clearSession() {
  useAuthStore.getState().logout()
  try { useAuthStore.persist.clearStorage() } catch { /* ignore */ }
  removeLegacyKeys()
  queryClient.cancelQueries()
  queryClient.clear()
}

/**
 * Keep tabs consistent: when another tab logs out, logs in or switches business,
 * re-read the persisted store here so this tab never sends another tab's business id
 * with stale cached data. Returns an unsubscribe function.
 */
export function startTabSync(): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== AUTH_STORAGE_KEY && e.key !== null) return
    const before = useAuthStore.getState()

    if (e.key === null || e.newValue === null) {
      // Storage cleared / logged out elsewhere. setState also re-persists the empty state, which is harmless.
      if (before.isAuthenticated || before.token) {
        useAuthStore.setState({ ...initialAuthState })
        queryClient.clear()
      }
      return
    }

    void Promise.resolve(useAuthStore.persist.rehydrate()).then(() => {
      const after = useAuthStore.getState()
      const switched = before.token !== after.token
        || before.currentBusiness?.id !== after.currentBusiness?.id
        || before.tenantId !== after.tenantId
      // resetQueries (not clear) so queries that are already mounted refetch with the new context.
      if (switched) void queryClient.resetQueries()
    })
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

/** After deleting a business: if it was the active one, leave the business context. */
export function clearBusinessContextIf(businessId: string | number) {
  const current = useAuthStore.getState().currentBusiness
  if (current && String(current.id) === String(businessId)) {
    queryClient.cancelQueries()
    queryClient.clear()
    useAuthStore.getState().clearBusiness()
  }
}

/** Change the active business: drop every cached query first so nothing leaks across businesses. */
export function switchBusinessContext(business: Business, permissions: string[] = []) {
  queryClient.cancelQueries()
  queryClient.clear()
  useAuthStore.getState().setBusiness(business, permissions)
}
