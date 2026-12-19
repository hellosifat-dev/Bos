import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { apiClient, isAuthEndpoint, setUnauthorizedHandler } from '../client'
import { useAuthStore, initialAuthState } from '@/stores/authStore'
import type { Business, User } from '@/types'

/** Adapter that answers every request with the given status and records the request config. */
function respondWith(status: number, seen: InternalAxiosRequestConfig[] = []): AxiosAdapter {
  return async (config) => {
    seen.push(config)
    const response = { data: { message: status === 401 ? 'Unauthenticated.' : 'ok' }, status, statusText: '', headers: {}, config }
    if (status >= 400) {
      const err = Object.assign(new Error(`Request failed with status code ${status}`), { config, response, isAxiosError: true })
      throw err
    }
    return response
  }
}

const signIn = () => useAuthStore.setState({
  ...initialAuthState,
  token: 'tok-123',
  tenantId: 'ten-1',
  user: { id: 'u1', name: 'Test' } as User,
  currentBusiness: { id: 'biz-1', name: 'Shop', currency: 'BDT' } as Business,
  permissions: ['orders.view'],
})

describe('isAuthEndpoint', () => {
  it('recognises credential endpoints, with or without a query string', () => {
    expect(isAuthEndpoint('/auth/login')).toBe(true)
    expect(isAuthEndpoint('/auth/2fa/verify?x=1')).toBe(true)
    expect(isAuthEndpoint('/auth/me')).toBe(false)
    expect(isAuthEndpoint('/orders')).toBe(false)
    expect(isAuthEndpoint(undefined)).toBe(false)
  })
})

describe('apiClient', () => {
  const handler = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    setUnauthorizedHandler(handler)
    handler.mockReset()
    window.history.replaceState(null, '', '/app/orders?page=2')
    signIn()
  })

  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
    useAuthStore.setState(initialAuthState)
  })

  it('sends auth and context headers from the store, and no branch header when none is selected', async () => {
    const seen: InternalAxiosRequestConfig[] = []
    await apiClient.get('/orders', { adapter: respondWith(200, seen) })
    const h = seen[0].headers
    expect(h.Authorization).toBe('Bearer tok-123')
    expect(h['X-Tenant-ID']).toBe('ten-1')
    expect(h['X-Business-ID']).toBe('biz-1')
    expect(h['X-Branch-ID']).toBeUndefined()
  })

  it('sends X-Branch-ID once a branch is selected', async () => {
    useAuthStore.setState({ currentBranchId: 'br-9' })
    const seen: InternalAxiosRequestConfig[] = []
    await apiClient.get('/orders', { adapter: respondWith(200, seen) })
    expect(seen[0].headers['X-Branch-ID']).toBe('br-9')
  })

  it('ends the session and redirects (keeping where the user was) on a 401 from a protected endpoint', async () => {
    await expect(apiClient.get('/orders', { adapter: respondWith(401) })).rejects.toMatchObject({ response: { status: 401 } })
    const s = useAuthStore.getState()
    expect(s.token).toBeNull()
    expect(s.currentBusiness).toBeNull()
    expect(s.permissions).toEqual([])
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith({ from: '/app/orders?page=2' })
  })

  it('handles a burst of parallel 401s only once', async () => {
    await Promise.allSettled([
      apiClient.get('/a', { adapter: respondWith(401) }),
      apiClient.get('/b', { adapter: respondWith(401) }),
      apiClient.get('/c', { adapter: respondWith(401) }),
    ])
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('leaves the session alone on a 401 from the login endpoint (wrong password)', async () => {
    await expect(apiClient.post('/auth/login', {}, { adapter: respondWith(401) })).rejects.toBeTruthy()
    expect(useAuthStore.getState().token).toBe('tok-123')
    expect(handler).not.toHaveBeenCalled()
  })

  it('does not treat 403 as logged out', async () => {
    await expect(apiClient.get('/users', { adapter: respondWith(403) })).rejects.toBeTruthy()
    expect(useAuthStore.getState().token).toBe('tok-123')
    expect(handler).not.toHaveBeenCalled()
  })
})
