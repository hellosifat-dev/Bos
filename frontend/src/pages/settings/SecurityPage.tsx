import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import QRCode from 'qrcode'
import { Monitor } from 'lucide-react'
import { Card, CardHeader, CardBody } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Spinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { authApi, type TwoFactorSetup } from '@/api/auth'
import { useAuthStore } from '@/stores/authStore'
import { formatDateTime, getErrorMessage, timeAgo } from '@/utils/format'
import type { AuthSession } from '@/types'

const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, 6)

/** Renders an otpauth:// URI as a QR code image (generated locally, never sent anywhere). */
function QrImage({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(value, { width: 200, margin: 1 })
      .then((url) => { if (alive) setSrc(url) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [value])
  if (failed) return <p className="text-sm text-gray-500">QR code unavailable; enter the key manually.</p>
  if (!src) return <div className="flex h-[200px] w-[200px] items-center justify-center"><Spinner /></div>
  return <img src={src} width={200} height={200} alt="QR code to add BOS to your authenticator app" className="rounded-lg border border-gray-200" />
}

function TwoFactorCard() {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const updateUser = useAuthStore((s) => s.updateUser)
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')

  const reset = () => { setPassword(''); setCode('') }

  const enable = useMutation({
    mutationFn: () => authApi.enable2FA(password),
    onSuccess: (res) => { setSetup(res.data.data); setPassword('') },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, 'Could not start two-factor setup.'))
      // 422 can also mean it is already on (e.g. enabled from another device): refresh the user.
      void qc.invalidateQueries({ queryKey: ['auth-me'] })
    },
  })

  const confirm = useMutation({
    mutationFn: () => authApi.verify2FA({ code }),
    onSuccess: () => {
      updateUser({ two_factor_enabled: true })
      setSetup(null); reset()
      toast.success('Two-factor authentication enabled.')
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Invalid code.')),
  })

  const disable = useMutation({
    mutationFn: () => authApi.disable2FA({ code, password }),
    onSuccess: () => {
      updateUser({ two_factor_enabled: false })
      reset()
      toast.success('Two-factor authentication disabled.')
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Invalid code or password.')),
  })

  const enabled = !!user?.two_factor_enabled

  const submitEnable = (e: FormEvent) => { e.preventDefault(); if (password) enable.mutate() }
  const submitConfirm = (e: FormEvent) => { e.preventDefault(); if (code.length === 6) confirm.mutate() }
  const submitDisable = (e: FormEvent) => { e.preventDefault(); if (code.length === 6 && password) disable.mutate() }

  return (
    <Card>
      <CardHeader
        title="Two-factor authentication"
        subtitle="Protect your account with a time-based code from an authenticator app."
      />
      <CardBody className="space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-600">Status:</span>
          <Badge variant={enabled ? 'success' : 'default'}>{enabled ? 'Enabled' : 'Disabled'}</Badge>
        </div>

        {!enabled && !setup && (
          <form onSubmit={submitEnable} className="space-y-3 max-w-sm">
            <Input label="Current password" type="password" autoComplete="current-password" value={password}
                   onChange={(e) => setPassword(e.target.value)} hint="Confirm it is you before turning on two-factor." required />
            <Button type="submit" loading={enable.isPending} disabled={!password}>Set up two-factor</Button>
          </form>
        )}

        {!enabled && setup && (
          <form onSubmit={submitConfirm} className="space-y-4">
            <p className="text-sm text-gray-600">
              Scan this QR code with your authenticator app (or enter the key by hand), then enter the 6-digit code to confirm.
            </p>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <QrImage value={setup.qr_url} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Setup key</p>
                <code className="block break-all rounded-lg bg-gray-50 p-3 font-mono text-sm tracking-wider">{setup.secret}</code>
              </div>
            </div>
            <div className="max-w-sm space-y-3">
              <Input label="Authentication code" value={code} maxLength={6} inputMode="numeric" autoComplete="one-time-code"
                     onChange={(e) => setCode(onlyDigits(e.target.value))} required />
              <div className="flex gap-2">
                <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>Confirm &amp; enable</Button>
                <Button type="button" variant="secondary" onClick={() => { setSetup(null); reset() }} disabled={confirm.isPending}>Cancel</Button>
              </div>
            </div>
          </form>
        )}

        {enabled && (
          <form onSubmit={submitDisable} className="max-w-sm space-y-3">
            <p className="text-sm text-gray-600">To turn off two-factor, enter a current code from your app and your password.</p>
            <Input label="Authentication code" value={code} maxLength={6} inputMode="numeric" autoComplete="one-time-code"
                   onChange={(e) => setCode(onlyDigits(e.target.value))} required />
            <Input label="Current password" type="password" autoComplete="current-password" value={password}
                   onChange={(e) => setPassword(e.target.value)} required />
            <Button type="submit" variant="danger" loading={disable.isPending} disabled={code.length !== 6 || !password}>
              Disable two-factor
            </Button>
          </form>
        )}
      </CardBody>
    </Card>
  )
}

function SessionsCard() {
  const qc = useQueryClient()
  const [revoking, setRevoking] = useState<AuthSession | null>(null)
  const { data: sessions = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => authApi.sessions().then((r) => r.data.data ?? []),
  })

  const revoke = useMutation({
    mutationFn: (id: number) => authApi.revokeSession(id),
    onSuccess: () => {
      toast.success('Session signed out.')
      setRevoking(null)
      void qc.invalidateQueries({ queryKey: ['auth-sessions'] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not sign out that session.')),
  })

  return (
    <Card>
      <CardHeader title="Sessions" subtitle="Devices and browsers signed in to your account. Sign out any you do not recognise." />
      <CardBody>
        {isLoading ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} retrying={isFetching} compact />
        ) : sessions.length === 0 ? (
          <p className="text-sm text-gray-500">No active sessions.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <Monitor className="h-5 w-5 flex-shrink-0 text-gray-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-sm font-medium text-gray-900">
                    {s.name || 'Session'}
                    {s.current && <Badge variant="success">This device</Badge>}
                  </p>
                  <p className="text-xs text-gray-500">
                    Signed in {formatDateTime(s.created_at)}
                    {s.last_used_at && <> · last active {timeAgo(s.last_used_at)}</>}
                  </p>
                </div>
                {!s.current && (
                  <Button variant="secondary" size="sm" onClick={() => setRevoking(s)}
                          aria-label={`Sign out session ${s.name || s.id}`}>
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!revoking}
        title="Sign out this session?"
        confirmLabel="Sign out"
        loading={revoke.isPending}
        onClose={() => setRevoking(null)}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
      >
        The device using <strong>{revoking?.name || 'this session'}</strong> will have to sign in again.
      </ConfirmDialog>
    </Card>
  )
}

/** Account security: two-factor authentication and signed-in sessions. */
export function SecurityPage() {
  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Security</h1>
      <TwoFactorCard />
      <SessionsCard />
    </div>
  )
}
