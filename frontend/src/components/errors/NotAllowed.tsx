import { Link } from 'react-router-dom'
import { Lock } from 'lucide-react'

/** Shown when a signed-in user opens a page their role does not allow. */
export function NotAllowed() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <Lock className="h-10 w-10 text-gray-300" aria-hidden="true" />
      <div>
        <h1 className="text-lg font-semibold text-gray-900">You do not have access to this page</h1>
        <p className="mt-1 text-sm text-gray-500">Ask the business owner to give your role the permission you need.</p>
      </div>
      <Link to="/app/dashboard"
            className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-4 text-sm font-medium text-white hover:bg-primary-700">
        Back to dashboard
      </Link>
    </div>
  )
}
