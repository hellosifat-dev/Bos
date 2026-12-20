import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CalendarDays, CheckSquare, Clock, Laptop, LifeBuoy, Megaphone, Palmtree, Pin, Wallet } from 'lucide-react'
import { officeApi, type MyPayslip } from '@/api/office'
import { supportApi } from '@/api/support'
import { TicketStatusBadge } from '../support/supportUi'
import { useAuthStore } from '@/stores/authStore'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Tabs } from '@/components/ui/Tabs'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { formatDate, money, timeAgo } from '@/utils/format'
import { PriorityMark, dueLabel } from './officeUi'

/** Employee self-service: today's work, shifts, meetings, leave, assets and payslips. */
export function MyWorkPage() {
  const user = useAuthStore((s) => s.user)
  const [tab, setTab] = useState<'today' | 'pay'>('today')
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['me', 'overview'], queryFn: () => officeApi.me() })
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{hello}, {user?.name?.split(' ')[0] ?? 'there'}</h1>
        <p className="text-sm text-gray-500">
          {data?.employee ? [data.employee.designation?.name, data.employee.department?.name, data.employee.branch?.name].filter(Boolean).join(', ') || data.employee.employee_code : 'Your tasks, shifts, meetings and leave in one place.'}
        </p>
      </div>
      {data?.employee && <Tabs label="My work sections" value={tab} onChange={setTab} tabs={[['today', 'My day'], ['pay', 'Payslips']] as const} />}

      {tab === 'pay' ? <Payslips /> : isLoading ? <PageSpinner /> : error ? <ErrorState error={error} title="Could not load your day." onRetry={() => refetch()} /> : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Count label="Open tasks" value={data!.task_counts.open} to="/app/tasks" />
            <Count label="Due today" value={data!.task_counts.due_today} to="/app/tasks" />
            <Count label="Late" value={data!.task_counts.late} to="/app/tasks" warn />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="My tasks" icon={CheckSquare} className="lg:col-span-2" link={{ to: '/app/tasks', label: 'All tasks' }}>
              {data!.tasks.length === 0 ? <Empty>Nothing on your list. Enjoy the quiet.</Empty> : (
                <ul className="divide-y divide-gray-100">
                  {data!.tasks.map((t) => (
                    <li key={t.id}>
                      <Link to={`/app/tasks/${t.id}`} className="flex items-center gap-3 py-2.5 hover:bg-gray-50">
                        <PriorityMark priority={t.priority} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">{t.title}</span>
                          {t.project && <span className="block truncate text-xs text-gray-500">{t.project.name}</span>}
                        </span>
                        {t.due_date && <span className={`text-xs ${t.is_late ? 'font-medium text-red-600' : 'text-gray-500'}`}>{dueLabel(t.due_date)}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="My shifts this week" icon={Clock}>
              {data!.shifts.length === 0 ? <Empty>No shifts planned for you.</Empty> : (
                <ul className="space-y-2">
                  {data!.shifts.map((s) => (
                    <li key={s.id} className="flex items-center justify-between rounded-lg px-2.5 py-2 text-sm" style={{ backgroundColor: `${s.shift.color}14`, borderLeft: `3px solid ${s.shift.color}` }}>
                      <span className="text-gray-800">{new Date(`${s.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                      <span className="font-medium tabular-nums text-gray-900">{s.shift.name} {s.shift.start_time} to {s.shift.end_time}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Coming up" icon={CalendarDays} link={{ to: '/app/calendar', label: 'Calendar' }}>
              {data!.meetings.length === 0 ? <Empty>No meetings in the next two weeks.</Empty> : (
                <ul className="space-y-2.5 text-sm">
                  {data!.meetings.map((m) => (
                    <li key={m.id}>
                      <p className="font-medium text-gray-900">{m.title}</p>
                      <p className="text-xs text-gray-500">{m.all_day ? formatDate(m.starts_at) : new Date(m.starts_at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{m.location ? `, ${m.location}` : ''}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Unread notices" icon={Megaphone} link={{ to: '/app/notices', label: 'Notice board' }}>
              {data!.notices.length === 0 ? <Empty>You are up to date.</Empty> : (
                <ul className="space-y-2 text-sm">
                  {data!.notices.map((n) => (
                    <li key={n.id}><Link to={`/app/notices/${n.id}`} className="flex items-start gap-1.5 hover:underline">
                      {n.pinned && <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Pinned" />}
                      <span className="text-gray-900">{n.title} <span className="text-xs text-gray-400">{timeAgo(n.created_at)}</span></span>
                    </Link></li>
                  ))}
                </ul>
              )}
            </Panel>

            {data!.employee && (
              <Panel title="My leave" icon={Palmtree} link={{ to: '/app/leave', label: 'Ask for leave' }}>
                <p className="mb-2 text-sm text-gray-600">{Number(data!.leave_taken)} days taken this year.</p>
                {data!.leave.length === 0 ? <Empty>No leave requests yet.</Empty> : (
                  <ul className="space-y-2 text-sm">
                    {data!.leave.map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-2">
                        <span className="text-gray-800">{formatDate(l.start_date)}{l.end_date !== l.start_date ? ` to ${formatDate(l.end_date)}` : ''} <span className="text-xs capitalize text-gray-500">{l.type}</span></span>
                        <Badge variant={l.status === 'approved' ? 'success' : l.status === 'rejected' ? 'danger' : 'warning'}>{l.status}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}

            {data!.assets.length > 0 && (
              <Panel title="Company items with me" icon={Laptop}>
                <ul className="space-y-1.5 text-sm">
                  {data!.assets.map((a) => <li key={a.id}><span className="font-mono text-xs text-gray-500">{a.tag}</span> <span className="text-gray-900">{a.name}</span>{a.serial_number && <span className="text-xs text-gray-500"> ({a.serial_number})</span>}</li>)}
                </ul>
              </Panel>
            )}

            <MyRequestsPanel />
          </div>
        </>
      )}
    </div>
  )
}

function Count({ label, value, to, warn }: { label: string; value: number; to: string; warn?: boolean }) {
  return (
    <Link to={to} className="rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-gray-300">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-0.5 text-2xl font-semibold tabular-nums ${warn && value > 0 ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
    </Link>
  )
}

function Panel({ title, icon: Icon, children, className = '', link }: { title: string; icon: React.ElementType; children: React.ReactNode; className?: string; link?: { to: string; label: string } }) {
  return (
    <section className={`rounded-xl border border-gray-200 bg-white p-4 ${className}`}>
      <header className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Icon className="h-4 w-4 text-gray-400" aria-hidden />{title}</h2>
        {link && <Link to={link.to} className="text-xs font-medium text-primary-700 hover:underline">{link.label}</Link>}
      </header>
      {children}
    </section>
  )
}

/** Open help requests to the support team. Hidden when the business has no support desk. */
function MyRequestsPanel() {
  const { data, error } = useQuery({ queryKey: ['my-requests'], queryFn: supportApi.myRequests, retry: false })
  if (error || !data) return null
  const open = data.filter((t) => t.status === 'open' || t.status === 'pending')
  return (
    <Panel title="My requests" icon={LifeBuoy} link={{ to: '/app/my-requests', label: open.length ? 'All requests' : 'Ask for help' }}>
      {open.length === 0 ? <Empty>Need something fixed or answered? Ask the support team.</Empty> : (
        <ul className="space-y-2 text-sm">
          {open.slice(0, 5).map((t) => (
            <li key={t.id}><Link to={`/app/my-requests/${t.id}`} className="flex items-center justify-between gap-2 hover:underline">
              <span className="truncate text-gray-900">{t.subject}</span><TicketStatusBadge status={t.status} />
            </Link></li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-gray-500">{children}</p>

function Payslips() {
  const [open, setOpen] = useState<MyPayslip | null>(null)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['me', 'payslips'], queryFn: () => officeApi.myPayslips() })
  if (isLoading) return <PageSpinner />
  if (error) return <ErrorState error={error} title="Could not load your payslips." onRetry={() => refetch()} />
  const monthName = (p: string) => new Date(`${p}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <>
      {data!.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
          <Wallet className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
          <p className="mt-3 text-sm text-gray-500">Your payslips appear here once payroll for a month is approved.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data!.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpen(p)} className="w-full rounded-xl border border-gray-200 bg-white p-4 text-left hover:border-gray-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600">
                <p className="text-sm text-gray-500">{monthName(p.run.period)}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{money(p.net)}</p>
                <p className="mt-1 text-xs text-gray-500">{p.run.status === 'paid' ? `Paid ${p.run.paid_at ? formatDate(p.run.paid_at) : ''}` : 'Approved, not paid yet'}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Modal open onClose={() => setOpen(null)} title={`Payslip for ${monthName(open.run.period)}`} subtitle={`${Number(open.present_days)} of ${Number(open.working_days)} working days present`}>
          <dl className="space-y-2 text-sm">
            <Line k="Basic pay" v={open.basic} />
            <Line k="Allowances" v={open.allowances} />
            {Number(open.bonus) > 0 && <Line k="Bonus" v={open.bonus} />}
            {Number(open.commission) > 0 && <Line k="Sales commission" v={open.commission} />}
            <Line k="Gross" v={open.gross} strong />
            {Number(open.absence_deduction) > 0 && <Line k="Absence" v={open.absence_deduction} minus />}
            {Number(open.deductions) > 0 && <Line k="Other deductions" v={open.deductions} minus />}
            <div className="border-t border-gray-200 pt-2"><Line k="You receive" v={open.net} strong /></div>
          </dl>
        </Modal>
      )}
    </>
  )
}

function Line({ k, v, strong, minus }: { k: string; v: string; strong?: boolean; minus?: boolean }) {
  return <div className="flex justify-between"><dt className="text-gray-600">{k}</dt><dd className={`tabular-nums ${strong ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{minus ? '−' : ''}{money(v)}</dd></div>
}
