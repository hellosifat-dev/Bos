import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { useAuthStore } from '@/stores/authStore'
import { clearSession } from '@/lib/session'

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

export const apiClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
  timeout: 30000,
})

// ── Request interceptor ────────────────────────────────────────────────────────
// Everything comes from the persisted Zustand store: one source of truth, no duplicate keys.
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const { token, pendingToken, tenantId, currentBusiness, currentBranchId } = useAuthStore.getState()

  const bearer = token ?? pendingToken
  if (bearer && !config.headers.Authorization) config.headers.Authorization = `Bearer ${bearer}`

  if (tenantId)           config.headers['X-Tenant-ID']   = tenantId
  if (currentBusiness?.id) config.headers['X-Business-ID'] = String(currentBusiness.id)
  // Branch context is optional; only send it when one is actually selected.
  if (currentBranchId)    config.headers['X-Branch-ID']   = currentBranchId

  return config
})

// ── Response interceptor ───────────────────────────────────────────────────────
/**
 * Endpoints whose 401 means "wrong credentials / code", not "session expired".
 * Their pages show the error themselves.
 */
const AUTH_ENDPOINTS = [
  '/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password',
  '/auth/send-otp', '/auth/verify-otp', '/auth/2fa/verify',
]

export function isAuthEndpoint(url: string | undefined): boolean {
  if (!url) return false
  const path = url.split('?')[0]
  return AUTH_ENDPOINTS.some((p) => path === p || path.endsWith(p))
}

export interface UnauthorizedInfo { from: string }

/** Default: hard redirect. The app replaces this with a router navigation at startup. */
let unauthorizedHandler: (info: UnauthorizedInfo) => void = ({ from }) => {
  window.location.assign(`/login?from=${encodeURIComponent(from)}`)
}

export function setUnauthorizedHandler(handler: (info: UnauthorizedInfo) => void) {
  unauthorizedHandler = handler
}

let handlingUnauthorized = false

/**
 * Tokens expire and there is no refresh-on-401 (refresh needs a still-valid token),
 * so any 401 from a protected endpoint ends the session: clear all auth state and
 * cached data, then send the user to /login remembering where they were.
 */
export function handleUnauthorized() {
  if (handlingUnauthorized) return
  handlingUnauthorized = true
  const from = `${window.location.pathname}${window.location.search}`
  clearSession()
  try {
    const onPublicPage = /^\/(login|register|forgot-password|reset-password|verify-otp|two-factor)/.test(window.location.pathname)
    if (!onPublicPage) unauthorizedHandler({ from })
  } finally {
    // Let the burst of parallel 401s from the same page settle before handling another.
    setTimeout(() => { handlingUnauthorized = false }, 1000)
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401 && !isAuthEndpoint(error.config?.url)) {
      handleUnauthorized()
    }
    return Promise.reject(error)
  }
)

export default apiClient
