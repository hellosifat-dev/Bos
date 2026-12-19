import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'

/** Shown for unknown URLs instead of silently redirecting to the dashboard. */
export function NotFoundPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <Compass className="h-10 w-10 text-gray-300" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-primary-600">404</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-900">Page not found</h1>
        <p className="mt-2 text-sm text-gray-500">The page you are looking for does not exist or has moved.</p>
      </div>
      <Link to={isAuthenticated ? '/app/dashboard' : '/login'}
            className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-4 text-sm font-medium text-white hover:bg-primary-700">
        {isAuthenticated ? 'Back to dashboard' : 'Go to sign in'}
      </Link>
    </div>
  )
}

/** Full-screen variant for URLs outside the app shell. */
export function StandaloneNotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <NotFoundPage />
    </div>
  )
}
