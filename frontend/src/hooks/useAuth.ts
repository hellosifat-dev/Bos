import { useMutation } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { authApi, type LoginPayload, type RegisterPayload } from '@/api/auth'
import { useAuthStore } from '@/stores/authStore'
import { clearSession } from '@/lib/session'
import { getErrorMessage } from '@/utils/format'
import { redirectTarget } from '@/utils/redirect'

/**
 * Login / register / logout flows. After sign-in the AuthGate fetches /auth/me
 * (token is part of its query key) and replaces the persisted permissions.
 */
export function useAuth() {
  const navigate  = useNavigate()
  const location  = useLocation()
  const setAuth   = useAuthStore((s) => s.setAuth)
  const setPendingToken = useAuthStore((s) => s.setPendingToken)
  const user      = useAuthStore((s) => s.user)
  const isAuth    = useAuthStore((s) => s.isAuthenticated)
  const from      = redirectTarget(location)

  // ── Login ──────────────────────────────────────────────────────────────────
  const loginMutation = useMutation({
    mutationFn: (data: LoginPayload) => authApi.login(data),
    onSuccess: ({ data: res }) => {
      if (!res.success) { toast.error(res.message || 'Login failed'); return }
      const { user: u, token, requires_2fa, requires_otp } = res.data

      if (requires_otp) {
        navigate('/verify-otp', { state: { email: u.email, type: 'email_verification', from } })
        return
      }
      if (requires_2fa && token) {
        // Limited challenge token: only valid for POST /auth/2fa/verify.
        clearSession()
        setPendingToken(token)
        navigate('/two-factor', { state: { from } })
        return
      }
      if (!token) { toast.error('Login failed'); return }

      clearSession() // drop any previous user's cached data / business context
      setAuth(u, token)
      toast.success(`Welcome back, ${u.name}!`)
      navigate(from, { replace: true })
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Login failed. Please check your credentials.'))
    },
  })

  // ── Register ───────────────────────────────────────────────────────────────
  const registerMutation = useMutation({
    mutationFn: (data: RegisterPayload) => authApi.register(data),
    onSuccess: ({ data: res }) => {
      if (!res.success) { toast.error(res.message || 'Registration failed'); return }
      if (res.data.token) {
        // Email verification disabled on the server: signed in straight away.
        clearSession()
        setAuth(res.data.user, res.data.token)
        toast.success('Account created!')
        navigate('/app/dashboard')
        return
      }
      toast.success('Account created! Please verify your email.')
      navigate('/verify-otp', { state: { email: res.data.user.email, type: 'email_verification' } })
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Registration failed.'))
    },
  })

  // ── Logout ─────────────────────────────────────────────────────────────────
  const logoutMutation = useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: () => {
      clearSession() // store, persisted storage, legacy keys and React Query cache
      navigate('/login', { replace: true })
      toast.success('Logged out successfully.')
    },
  })

  return {
    user,
    isAuth,
    login:         loginMutation.mutate,
    register:      registerMutation.mutate,
    logout:        logoutMutation.mutate,
    isLoggingIn:   loginMutation.isPending,
    isRegistering: registerMutation.isPending,
    // Expose full mutation objects so pages can read .error, .isPending directly
    loginMutation,
    registerMutation,
    logoutMutation,
  }
}
