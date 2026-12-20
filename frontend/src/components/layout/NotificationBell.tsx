import { Fragment } from 'react'
import { Popover, Transition } from '@headlessui/react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { clsx } from 'clsx'
import { notificationsApi, type AppNotification } from '@/api/superapp'
import { useAuthStore } from '@/stores/authStore'

const dot: Record<AppNotification['kind'], string> = {
  info: 'bg-gray-400', approval: 'bg-amber-500', success: 'bg-green-500', warning: 'bg-red-500',
}

/** The bell in the header: the latest notifications for this business, checked every minute. */
export function NotificationBell() {
  const businessId = useAuthStore((s) => s.currentBusiness?.id)
  const navigate = useNavigate()
  const qc = useQueryClient()

  const { data } = useQuery({
    queryKey: ['notifications', businessId],
    queryFn: notificationsApi.list,
    enabled: !!businessId,
    refetchInterval: 60_000,
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] })
  const readOne = useMutation({ mutationFn: notificationsApi.read, onSuccess: refresh })
  const readAll = useMutation({ mutationFn: notificationsApi.readAll, onSuccess: refresh })

  if (!businessId) return null
  const unread = data?.meta.unread ?? 0
  const items = data?.data ?? []

  return (
    <Popover className="relative">
      <Popover.Button
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </Popover.Button>
      <Transition as={Fragment} enter="transition ease-out duration-100" enterFrom="opacity-0 translate-y-1" enterTo="opacity-100 translate-y-0" leave="transition ease-in duration-75" leaveFrom="opacity-100" leaveTo="opacity-0">
        <Popover.Panel className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-black/5">
          {({ close }) => (
            <>
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                <p className="text-sm font-semibold text-gray-900">Notifications</p>
                {unread > 0 && (
                  <button type="button" onClick={() => readAll.mutate()} className="text-xs font-medium text-primary-600 hover:text-primary-700">
                    Mark all as read
                  </button>
                )}
              </div>
              <ul className="max-h-96 overflow-y-auto">
                {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-gray-500">You are all caught up.</li>}
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.read_at) readOne.mutate(n.id)
                        close()
                        if (n.link) navigate(n.link)
                      }}
                      className={clsx('flex w-full gap-3 px-4 py-3 text-left hover:bg-gray-50', !n.read_at && 'bg-primary-50/40')}
                    >
                      <span className={clsx('mt-1.5 h-2 w-2 flex-shrink-0 rounded-full', n.read_at ? 'bg-transparent' : dot[n.kind])} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-gray-900">{n.title}</span>
                        {n.body && <span className="block text-xs text-gray-600">{n.body}</span>}
                        <span className="mt-0.5 block text-xs text-gray-400">{formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Popover.Panel>
      </Transition>
    </Popover>
  )
}
