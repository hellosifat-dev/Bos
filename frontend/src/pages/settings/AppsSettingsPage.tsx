import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { clsx } from 'clsx'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { appsApi, type AppInfo } from '@/api/superapp'
import { businessApi } from '@/api/business'
import { appIcon } from '@/components/apps/appIcons'
import { useAuthStore } from '@/stores/authStore'
import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage } from '@/utils/format'
import { BusinessTypePicker } from '@/pages/business/BusinessTypePicker'
import type { BusinessType } from '@/types'

/**
 * Settings, Apps: what kind of business this is, and which apps are on.
 * Switching an app off hides it and closes its API for everyone, owner included.
 */
export function AppsSettingsPage() {
  const business = useAuthStore((s) => s.currentBusiness)
  const updateBusiness = useAuthStore((s) => s.updateBusiness)
  const { can } = usePermission()
  // Owners hold every permission, so this covers the owner and business admins.
  const mayEdit = can('businesses.edit')
  const qc = useQueryClient()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['apps', business?.id],
    queryFn: appsApi.get,
    enabled: !!business,
  })

  const [types, setTypes] = useState<BusinessType[]>([])
  const [on, setOn] = useState<string[]>([])
  useEffect(() => {
    if (!data) return
    setTypes(data.business_types)
    setOn(data.apps.filter((a) => a.enabled).map((a) => a.key))
  }, [data])

  // Permissions change with the apps, so the menu and pages must reload them.
  const refreshAccess = (next: Awaited<ReturnType<typeof appsApi.get>>) => {
    qc.setQueryData(['apps', business?.id], next)
    void qc.invalidateQueries({ queryKey: ['auth-me'] })
  }

  const saveTypes = useMutation({
    mutationFn: async () => {
      await businessApi.update(String(business!.id), { business_types: types })
      return appsApi.get()
    },
    onSuccess: (next) => {
      updateBusiness({ business_types: types, business_type: types[0] })
      refreshAccess(next)
      toast.success('Business types saved')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const saveApps = useMutation({
    mutationFn: (reset: boolean) => appsApi.update(on, reset),
    onSuccess: (next) => { refreshAccess(next); toast.success('Apps saved') },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) return <div className="flex justify-center py-16"><Spinner /></div>
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />

  const typesChanged = types.join() !== data.business_types.join()
  const appsChanged = on.slice().sort().join() !== data.apps.filter((a) => a.enabled).map((a) => a.key).sort().join()
  const groups = [...new Set(data.apps.map((a) => a.group))]

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Apps</h1>
        <p className="mt-1 text-sm text-gray-500">
          Choose what kind of business {business?.name} is, then switch apps on or off. Staff only ever see the apps that are on, and only the parts their role allows.
        </p>
      </div>

      <Card>
        <BusinessTypePicker value={types} onChange={setTypes} label="Business types" />
        {mayEdit && (
          <div className="mt-4 flex justify-end">
            <Button onClick={() => saveTypes.mutate()} disabled={!typesChanged || types.length === 0} loading={saveTypes.isPending}>
              Save business types
            </Button>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Apps in this business</h2>
            <p className="mt-0.5 text-sm text-gray-500">
              {data.customised ? 'You picked these by hand.' : 'These follow your business types. New apps that fit your types switch on by themselves.'}
            </p>
          </div>
          {mayEdit && data.customised && (
            <Button variant="secondary" size="sm" onClick={() => saveApps.mutate(true)} loading={saveApps.isPending && saveApps.variables === true}>
              Use the defaults for my types
            </Button>
          )}
        </div>

        <div className="mt-5 space-y-6">
          {groups.map((g) => (
            <section key={g} aria-labelledby={`apps-${g}`}>
              <h3 id={`apps-${g}`} className="text-sm font-semibold text-gray-700">{g}</h3>
              <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
                {data.apps.filter((a) => a.group === g).map((a) => (
                  <AppRow key={a.key} app={a} on={on.includes(a.key)} disabled={!mayEdit}
                    onToggle={() => setOn((cur) => (cur.includes(a.key) ? cur.filter((k) => k !== a.key) : [...cur, a.key]))} />
                ))}
              </ul>
            </section>
          ))}
        </div>

        {mayEdit ? (
          <div className="mt-5 flex justify-end">
            <Button onClick={() => saveApps.mutate(false)} disabled={!appsChanged} loading={saveApps.isPending && saveApps.variables === false}>
              Save apps
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-gray-500">Only the owner or a business admin can change apps.</p>
        )}
      </Card>
    </div>
  )
}

function AppRow({ app, on, disabled, onToggle }: { app: AppInfo; on: boolean; disabled: boolean; onToggle: () => void }) {
  const Icon = appIcon(app.icon)
  const id = `app-toggle-${app.key}`
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className={clsx('rounded-lg p-2', on ? 'bg-primary-50 text-primary-600' : 'bg-gray-100 text-gray-400')}>
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="text-sm font-medium text-gray-900">
          {app.label}
          {app.suggested && <span className="ml-2 text-xs font-normal text-gray-400">fits your business</span>}
        </label>
        <p className="text-xs text-gray-500">{app.description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        disabled={disabled}
        onClick={onToggle}
        className={clsx(
          'relative inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:opacity-50',
          on ? 'bg-primary-600' : 'bg-gray-200',
        )}
      >
        <span className={clsx('pointer-events-none mt-0.5 inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', on ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
    </li>
  )
}
