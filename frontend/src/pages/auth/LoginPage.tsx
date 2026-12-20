import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'
import { Eye, EyeOff, Mail, Lock, Sparkles } from 'lucide-react'
import { apiClient } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { Input  } from '@/components/ui/Input'
import { Alert  } from '@/components/ui/Alert'
import { useAuth } from '@/hooks/useAuth'
import { getErrorMessage } from '@/utils/format'

const schema = z.object({
  email:    z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
})

type FormData = z.infer<typeof schema>

interface DemoInfo { enabled: boolean; email?: string; password?: string }

export function LoginPage() {
  const [showPass, setShowPass] = useState(false)
  const { loginMutation } = useAuth()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  const onSubmit = (data: FormData) => {
    loginMutation.mutate({ email: data.email, password: data.password })
  }

  // Public demo builds expose a shared sign-in; elsewhere this returns enabled: false.
  const demo = useQuery({
    queryKey: ['demo-info'],
    queryFn: async () => (await apiClient.get<{ data: DemoInfo }>('/demo')).data.data,
    staleTime: Infinity,
    retry: false,
  })
  const demoLogin = () => {
    if (demo.data?.email && demo.data.password) {
      loginMutation.mutate({ email: demo.data.email, password: demo.data.password })
    }
  }

  return (
    <>
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Welcome back</h2>
        <p className="mt-1 text-sm text-gray-500">Sign in to your account to continue</p>
      </div>

      {demo.data?.enabled && (
        <div className="mb-5 rounded-xl border border-primary-200 bg-primary-50 p-4">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900">Live demo</p>
              <p className="mt-0.5 text-sm text-gray-600">
                Explore a sample shop with six weeks of sales, stock, staff and books. Data resets every night.
              </p>
              <p className="mt-2 break-all font-mono text-xs text-gray-500">{demo.data.email} / {demo.data.password}</p>
              <Button type="button" size="sm" className="mt-3" loading={loginMutation.isPending} onClick={demoLogin}>
                Enter the demo
              </Button>
            </div>
          </div>
        </div>
      )}

      {loginMutation.error && !loginMutation.isPending && (
        <Alert variant="error" className="mb-5">
          {getErrorMessage(loginMutation.error, 'Invalid credentials. Please try again.')}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          leftIcon={<Mail className="h-4 w-4" />}
          error={errors.email?.message}
          required
          {...register('email')}
        />

        <Input
          label="Password"
          type={showPass ? 'text' : 'password'}
          autoComplete="current-password"
          placeholder="••••••••"
          leftIcon={<Lock className="h-4 w-4" />}
          rightIcon={
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="rounded text-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              aria-label={showPass ? 'Hide password' : 'Show password'}
              aria-pressed={showPass}
            >
              {showPass ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          }
          error={errors.password?.message}
          required
          {...register('password')}
        />

        <div className="flex items-center justify-end">
          <Link to="/forgot-password" className="text-sm text-primary-600 hover:text-primary-700">
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          className="w-full"
          size="lg"
          loading={loginMutation.isPending}
        >
          Sign in
        </Button>
      </form>

      {!demo.data?.enabled && <p className="mt-6 text-center text-sm text-gray-500">
        Don't have an account?{' '}
        <Link to="/register" className="font-medium text-primary-600 hover:text-primary-700">
          Create one
        </Link>
      </p>}
    </>
  )
}
