import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ArrowLeft } from 'lucide-react'

import { usersApi, rolesApi } from '@/api/users'
import { branchApi } from '@/api/business'
import { Card, CardHeader, CardBody, CardFooter } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { PageSpinner } from '@/components/ui/Spinner'
import { Alert } from '@/components/ui/Alert'
import { ErrorState } from '@/components/ui/ErrorState'
import { getErrorMessage } from '@/utils/format'

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  email: z.string().email('Invalid email'),
  phone: z.string().optional(),
  /** '' = no role in this business. */
  role_id: z.string(),
  branch_id: z.string(),
  status: z.enum(['active', 'inactive', 'suspended']),
})

type FormData = z.infer<typeof schema>

export default function UserEditPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: user, isLoading: userLoading, error: userError, refetch, isFetching } = useQuery({
    queryKey: ['user', id],
    queryFn: () => usersApi.get(id!).then((r) => r.data.data),
    enabled: !!id,
  })

  const { data: roles = [] } = useQuery({
    queryKey: ['roles', 'options'],
    queryFn: () => rolesApi.list({ per_page: 100 }).then((r) => r.data.data ?? []),
  })

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', 'options'],
    queryFn: () => branchApi.list({ per_page: 100 }).then((r) => r.data.data ?? []),
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, dirtyFields, isDirty },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', phone: '', role_id: '', branch_id: '', status: 'active' },
  })

  useEffect(() => {
    if (user) {
      reset({
        name: user.name,
        email: user.email,
        phone: user.phone ?? '',
        role_id: user.roles?.[0]?.id ? String(user.roles[0].id) : '',
        branch_id: user.branch_id != null ? String(user.branch_id) : '',
        status: user.status ?? 'active',
      })
    }
  }, [user, reset])

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      // Only send what changed: the API refuses some fields for some editors
      // (e.g. a non-owner changing the owner's email), and role changes replace the role.
      const payload: Parameters<typeof usersApi.update>[1] = {}
      if (dirtyFields.name)   payload.name = data.name.trim()
      if (dirtyFields.email)  payload.email = data.email
      if (dirtyFields.phone)  payload.phone = data.phone?.trim() || undefined
      if (dirtyFields.status) payload.status = data.status
      if (dirtyFields.role_id || dirtyFields.branch_id) {
        payload.role_id = data.role_id || null
        payload.branch_id = data.role_id && data.branch_id ? data.branch_id : null
      }
      return usersApi.update(id!, payload)
    },
    onSuccess: () => {
      toast.success('User updated successfully')
      queryClient.invalidateQueries({ queryKey: ['users'] })
      queryClient.invalidateQueries({ queryKey: ['user', id] })
      navigate('/app/users')
    },
    onError: (err: unknown) => toast.error(getErrorMessage(err, 'Failed to update user')),
  })

  if (userLoading) return <PageSpinner />
  if (userError || !user) {
    return <ErrorState error={userError} title="Failed to load user." onRetry={() => refetch()} retrying={isFetching} />
  }

  return (
    <div className="max-w-2xl mx-auto">
      <button
        type="button"
        onClick={() => navigate('/app/users')}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 mb-6"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to Users
      </button>

      <Card>
        <CardHeader
          title="Edit User"
          subtitle={`Editing: ${user.name}`}
        />
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
          <CardBody className="space-y-4">
            {mutation.isError && (
              <Alert variant="error">{getErrorMessage(mutation.error, 'Failed to update user')}</Alert>
            )}
            <Input
              label="Full Name"
              placeholder="e.g. John Doe"
              error={errors.name?.message}
              required
              {...register('name')}
            />
            <Input
              label="Email Address"
              type="email"
              placeholder="john@company.com"
              error={errors.email?.message}
              required
              {...register('email')}
            />
            <Input
              label="Phone"
              placeholder="+880 1XXXXXXXXX"
              error={errors.phone?.message}
              {...register('phone')}
            />

            <Select
              label="Role in this business"
              error={errors.role_id?.message}
              hint="Choose “No role” to remove the user's access to this business."
              options={[{ value: '', label: 'No role' }, ...roles.map((role) => ({ value: String(role.id), label: role.name }))]}
              {...register('role_id')}
            />

            {branches.length > 0 && (
              <Select
                label="Branch (optional)"
                hint="Limit the role to one branch. Leave empty for the whole business."
                options={[{ value: '', label: 'All branches' }, ...branches.map((b) => ({ value: String(b.id), label: b.name }))]}
                {...register('branch_id')}
              />
            )}

            <Select
              label="Status"
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
                { value: 'suspended', label: 'Suspended' },
              ]}
              {...register('status')}
            />
          </CardBody>

          <CardFooter className="flex justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigate('/app/users')}
            >
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending} disabled={!isDirty}>
              Save Changes
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
