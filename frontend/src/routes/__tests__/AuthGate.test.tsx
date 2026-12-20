import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthGate } from '@/routes/PrivateRoute'
import { useAuthStore, initialAuthState } from '@/stores/authStore'
import type { Business, User } from '@/types'

vi.mock('@/api/auth', () => ({
  authApi: {
    // A plain function: the config's restoreMocks would wipe a vi.fn() result before each test.
    me: () => Promise.resolve({
      data: { data: { id: 1, name: 'Rahim', email: 'demo@example.com', permissions: ['orders.view'] } },
    }),
  },
}))

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthGate><p>app content</p></AuthGate>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AuthGate', () => {
  beforeEach(() => useAuthStore.setState({ ...initialAuthState }))

  it('shows the app after a page reload with a saved session and business', async () => {
    // State as restored from localStorage: token and business already set, so no auto-pick runs.
    useAuthStore.setState({
      token: 't1', isAuthenticated: true,
      user: { id: 1, name: 'Rahim', email: 'demo@example.com' } as unknown as User,
      currentBusiness: { id: 7, name: 'Rahim Traders' } as unknown as Business,
    })

    renderGate()

    expect(await screen.findByText('app content')).toBeTruthy()
    expect(useAuthStore.getState().permissions).toEqual(['orders.view'])
  })
})
