import { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { Card, CardBody, CardHeader, CardFooter } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { PageSpinner } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/ui/ErrorState'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { NotAllowed } from '@/components/errors/NotAllowed'
import { businessApi } from '@/api/business'
import { useAuthStore } from '@/stores/authStore'
import { usePermission } from '@/hooks/usePermission'
import { clearBusinessContextIf } from '@/lib/session'
import { getErrorMessage } from '@/utils/format'
import type { Business } from '@/types'
import { currencyOptions, languageOptions, timezoneOptions, weekdayOptions, withCurrent } from './options'

const schema = z.object({
  name:        z.string().trim().min(2, 'Business name is required').max(255),
  legal_name:  z.string().max(255).optional(),
  email:       z.string().email('Enter a valid email').optional().or(z.literal('')),
  phone:       z.string().max(50).optional(),
  line1:       z.string().optional(),
  line2:       z.string().optional(),
  city:        z.string().optional(),
  state:       z.string().optional(),
  postal_code: z.string().optional(),
  currency:    z.string().length(3, 'Select a currency'),
  timezone:    z.string().min(1, 'Select a timezone'),
  language:    z.string().optional(),
})
type FormData = z.infer<typeof schema>

const toForm = (b: Business): FormData => ({
  name:        b.name ?? '',
  legal_name:  b.legal_name ?? '',
  email:       b.email ?? '',
  phone:       b.phone ?? '',
  line1:       b.address?.line1 ?? '',
  line2:       b.address?.line2 ?? '',
  city:        b.address?.city ?? '',
  state:       b.address?.state ?? '',
  postal_code: b.address?.postal_code ?? '',
  currency:    b.currency ?? '',
  timezone:    b.timezone ?? '',
  language:    b.language ?? 'en',
})

const blank = (v?: string) => (v && v.trim() ? v.trim() : null)

/** Edit a business: identity, contact details, localisation and working week. */
export function BusinessSettingsPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { can } = usePermission()
  const user = useAuthStore((s) => s.user)
  const currentBusinessId = useAuthStore((s) => s.currentBusiness?.id)
  const updateBusiness = useAuthStore((s) => s.updateBusiness)
  const [weekend, setWeekend] = useState<number[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { data: business, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['business', id],
    queryFn: () => businessApi.get(id).then((r) => r.data.data),
    enabled: !!id,
  })

  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<FormData>({ resolver: zodResolver(schema) })

  const initialWeekend = business?.settings?.weekend_days ?? []
  useEffect(() => {
    if (!business) return
    reset(toForm(business))
    setWeekend([...(business.settings?.weekend_days ?? [])].sort())
  }, [business, reset])

  const isCurrent = !!business && String(business.id) === String(currentBusinessId)
  const isOwner = !!business && !!user && (
    String(business.owner_id ?? business.owner?.id ?? '') === String(user.id)
  )
  // Permissions in the store belong to the active business only.
  const canEdit = isOwner || (isCurrent && can('businesses.edit'))
  const canDelete = isOwner || (isCurrent && can('businesses.delete'))

  const save = useMutation({
    mutationFn: (data: FormData) => {
      const address = {
        ...(business?.address ?? {}),
        line1: blank(data.line1), line2: blank(data.line2), city: blank(data.city),
        state: blank(data.state), postal_code: blank(data.postal_code),
      }
      return businessApi.update(id, {
        name: data.name.trim(),
        legal_name: blank(data.legal_name),
        email: data.email || undefined,
        phone: blank(data.phone),
        currency: data.currency,
        timezone: data.timezone,
        language: data.language || undefined,
        address: address as Business['address'],
        // Merge so other settings stored on the business are kept.
        settings: { ...(business?.settings ?? {}), weekend_days: weekend },
      })
    },
    onSuccess: (res) => {
      const updated = res.data.data
      toast.success('Business settings saved.')
      if (isCurrent && updated) updateBusiness(updated)
      qc.setQueryData(['business', id], updated)
      void qc.invalidateQueries({ queryKey: ['businesses'] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not save business settings.')),
  })

  const destroy = useMutation({
    mutationFn: () => businessApi.destroy(id),
    onSuccess: () => {
      toast.success('Business deleted.')
      setConfirmDelete(false)
      clearBusinessContextIf(id)
      void qc.invalidateQueries({ queryKey: ['businesses'] })
      navigate('/app/businesses', { replace: true })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, 'Could not delete this business.')),
  })

  if (isLoading) return <PageSpinner />
  if (error || !business) {
    return <ErrorState error={error} title="Could not load this business." onRetry={() => refetch()} retrying={isFetching} />
  }
  if (!canEdit) return <NotAllowed />

  const weekendChanged = weekend.join(',') !== [...initialWeekend].sort().join(',')
  const toggleDay = (d: number) =>
    setWeekend((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()))

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link to="/app/businesses" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Businesses
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">{business.name} settings</h1>
      </div>

      <form onSubmit={handleSubmit((d) => save.mutate(d))} className="space-y-6" noValidate>
        <Card>
          <CardHeader title="Business details" />
          <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Business name" required error={errors.name?.message} {...register('name')} />
            <Input label="Legal name" error={errors.legal_name?.message} {...register('legal_name')} />
            <Input label="Email" type="email" error={errors.email?.message} {...register('email')} />
            <Input label="Phone" type="tel" error={errors.phone?.message} {...register('phone')} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Address" />
          <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Address line 1" {...register('line1')} />
            <Input label="Address line 2" {...register('line2')} />
            <Input label="City" {...register('city')} />
            <Input label="State / division" {...register('state')} />
            <Input label="Postal code" {...register('postal_code')} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Localisation" subtitle="Used for prices, dates and reports in this business." />
          <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select label="Currency" required options={withCurrent(currencyOptions, business.currency)}
                    error={errors.currency?.message} {...register('currency')} />
            <Select label="Timezone" required options={withCurrent(timezoneOptions, business.timezone)}
                    error={errors.timezone?.message} {...register('timezone')} />
            <Select label="Language" options={withCurrent(languageOptions, business.language)} {...register('language')} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Working week" subtitle="Weekend days are skipped for attendance and leave." />
          <CardBody>
            <fieldset>
              <legend className="sr-only">Weekend days</legend>
              <div className="flex flex-wrap gap-2">
                {weekdayOptions.map((d) => {
                  const on = weekend.includes(d.value)
                  return (
                    <label key={d.value}
                           className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-primary-500 ${
                             on ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                      <input type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                             checked={on} onChange={() => toggleDay(d.value)} />
                      {d.label}
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </CardBody>
          <CardFooter className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={(!isDirty && !weekendChanged) || save.isPending}
                    onClick={() => { reset(toForm(business)); setWeekend([...initialWeekend].sort()) }}>
              Discard changes
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!isDirty && !weekendChanged}>Save settings</Button>
          </CardFooter>
        </Card>
      </form>

      {canDelete && (
        <Card>
          <CardHeader title="Delete business" subtitle="Removes this business and its data for everyone in it." />
          <CardBody>
            <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>
              Delete business
            </Button>
          </CardBody>
        </Card>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this business?"
        confirmLabel="Delete business"
        loading={destroy.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => destroy.mutate()}
      >
        <strong>{business.name}</strong> and everything in it will be deleted. This cannot be undone from the app.
      </ConfirmDialog>
    </div>
  )
}
