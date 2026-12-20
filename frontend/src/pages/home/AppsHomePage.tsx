import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Inbox, Search, ArrowRight, Settings2 } from 'lucide-react'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { appsApi, approvalsApi } from '@/api/superapp'
import { appIcon } from '@/components/apps/appIcons'
import { useAuthStore } from '@/stores/authStore'
import { usePermission } from '@/hooks/usePermission'
import { openCommandPalette } from '@/components/layout/CommandPalette'

/**
 * The landing page: every app this person can open, grouped, plus what is
 * waiting for them. Each tile opens the app's main screen.
 */
export function AppsHomePage() {
  const user = useAuthStore((s) => s.user)
  const business = useAuthStore((s) => s.currentBusiness)
  const { can } = usePermission()

  const apps = useQuery({ queryKey: ['apps', business?.id], queryFn: appsApi.get, enabled: !!business })
  const approvals = useQuery({ queryKey: ['approvals', business?.id], queryFn: approvalsApi.list, enabled: !!business })

  if (!business) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-gray-200 bg-white p-10 text-center">
        <h1 className="text-xl font-semibold text-gray-900">Welcome, {user?.name?.split(' ')[0]}</h1>
        <p className="mt-2 text-sm text-gray-500">Choose a business or create one to see its apps.</p>
        <Link to="/app/businesses" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:text-primary-700">
          Go to businesses <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    )
  }

  // An app shows when it is on and the person may open at least one part of it.
  const mine = (apps.data?.apps ?? []).filter((a) => a.enabled && a.modules.some((m) => can(`${m}.view`)))
  const groups = [...new Set(mine.map((a) => a.group))]
  const waiting = approvals.data?.length ?? 0
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">{business.name}</p>
          <h1 className="text-2xl font-bold text-gray-900">{greeting}, {user?.name?.split(' ')[0]}</h1>
        </div>
        <button
          type="button"
          onClick={openCommandPalette}
          className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-500 hover:border-gray-300 sm:w-72"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="flex-1 text-left">Search customers, products, orders…</span>
          <kbd className="hidden rounded border border-gray-200 px-1.5 text-xs text-gray-400 sm:inline">Ctrl K</kbd>
        </button>
      </div>

      {waiting > 0 && (
        <Link to="/app/approvals" className="flex items-center gap-4 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 hover:border-amber-300">
          <Inbox className="h-6 w-6 text-amber-600" aria-hidden="true" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-gray-900">{waiting} {waiting === 1 ? 'request is' : 'requests are'} waiting for your decision</p>
            <p className="text-xs text-gray-600">Leave, expenses and payroll in one place.</p>
          </div>
          <ArrowRight className="h-5 w-5 text-amber-600" aria-hidden="true" />
        </Link>
      )}

      {apps.isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : apps.error ? (
        <ErrorState error={apps.error} onRetry={() => apps.refetch()} />
      ) : mine.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          No apps are open to you yet. Ask the owner to give your account a role.
        </div>
      ) : (
        groups.map((g) => (
          <section key={g} aria-labelledby={`home-${g}`}>
            <h2 id={`home-${g}`} className="mb-3 text-sm font-semibold text-gray-700">{g}</h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {mine.filter((a) => a.group === g).map((a) => {
                const Icon = appIcon(a.icon)
                return (
                  <li key={a.key}>
                    <Link to={a.href} className="flex h-full items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-primary-300 hover:bg-primary-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                      <div className="rounded-lg bg-primary-50 p-2.5 text-primary-600"><Icon className="h-5 w-5" aria-hidden="true" /></div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{a.label}</p>
                        <p className="mt-0.5 text-xs text-gray-500">{a.description}</p>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}

      {can('businesses.edit') && (
        <Link to="/app/settings/apps" className="inline-flex items-center gap-2 text-sm font-medium text-primary-600 hover:text-primary-700">
          <Settings2 className="h-4 w-4" aria-hidden="true" /> Switch apps on or off
        </Link>
      )}
    </div>
  )
}
