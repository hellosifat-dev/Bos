import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { User, Business } from '@/types'

export const AUTH_STORAGE_KEY = 'bos-auth'

interface AuthState {
  user: User | null
  token: string | null
  /** Limited "2fa-pending" challenge token, only valid for POST /auth/2fa/verify. */
  pendingToken: string | null
  tenantId: string | null
  currentBusiness: Business | null
  currentBranchId: string | null
  permissions: string[]
  isAuthenticated: boolean
}

interface AuthActions {
  setAuth: (user: User, token: string) => void
  setPendingToken: (token: string | null) => void
  setUser: (user: User) => void
  setTenant: (tenantId: string) => void
  setBusiness: (business: Business, permissions?: string[]) => void
  /** Patch the current business in place (e.g. after editing its settings). */
  updateBusiness: (business: Partial<Business>) => void
  clearBusiness: () => void
  setBranch: (branchId: string | null) => void
  setPermissions: (permissions: string[]) => void
  logout: () => void
  updateUser: (user: Partial<User>) => void
}

export const initialAuthState: AuthState = {
  user:            null,
  token:           null,
  pendingToken:    null,
  tenantId:        null,
  currentBusiness: null,
  currentBranchId: null,
  permissions:     [],
  isAuthenticated: false,
}

/**
 * Single source of truth for auth + tenant/business/branch context.
 * Persisted to localStorage under `bos-auth`; the API client reads it via getState().
 */
export const useAuthStore = create<AuthState & AuthActions>()(
  persist(
    (set) => ({
      ...initialAuthState,

      setAuth: (user, token) =>
        set((s) => {
          // Default to the user's primary tenant unless one is already selected.
          const tenant = user.tenants?.find((t) => t.is_primary) ?? user.tenants?.[0]
          return {
            user, token, pendingToken: null, isAuthenticated: true,
            tenantId: s.tenantId ?? (tenant ? String(tenant.id) : null),
          }
        }),

      setPendingToken: (pendingToken) => set({ pendingToken }),

      setUser: (user) => set({ user }),

      setTenant: (tenantId) => set({ tenantId }),

      setBusiness: (business, permissions = []) =>
        set({ currentBusiness: business, permissions, currentBranchId: null }),

      updateBusiness: (patch) =>
        set((s) => ({ currentBusiness: s.currentBusiness ? { ...s.currentBusiness, ...patch } : s.currentBusiness })),

      clearBusiness: () => set({ currentBusiness: null, currentBranchId: null, permissions: [] }),

      setBranch: (currentBranchId) => set({ currentBranchId }),

      setPermissions: (permissions) => set({ permissions }),

      updateUser: (userData) =>
        set((state) => ({ user: state.user ? { ...state.user, ...userData } : null })),

      logout: () => set({ ...initialAuthState }),
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state): AuthState => ({
        user:            state.user,
        token:           state.token,
        pendingToken:    state.pendingToken,
        tenantId:        state.tenantId,
        currentBusiness: state.currentBusiness,
        currentBranchId: state.currentBranchId,
        permissions:     state.permissions,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
)
