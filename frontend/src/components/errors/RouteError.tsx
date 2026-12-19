import { Component, type ErrorInfo, type ReactNode } from 'react'
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { NotFoundPage } from './NotFoundPage'

/** True when a lazy route chunk could not be fetched — usually a new deploy replaced the old files. */
export function isChunkLoadError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null
  const msg = `${e?.name ?? ''} ${e?.message ?? ''}`
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(msg)
}

export function ErrorFallback({ error, onReset }: { error: unknown; onReset?: () => void }) {
  if (isChunkLoadError(error)) {
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <RefreshCw className="h-10 w-10 text-primary-500" aria-hidden="true" />
        <div>
          <h1 className="text-lg font-semibold text-gray-900">A new version is available</h1>
          <p className="mt-1 text-sm text-gray-500">Reload the page to get the latest version of BOS.</p>
        </div>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    )
  }

  const message = error instanceof Error ? error.message : undefined
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <AlertTriangle className="h-10 w-10 text-red-400" aria-hidden="true" />
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Something went wrong</h1>
        <p className="mt-1 text-sm text-gray-500">This page hit an unexpected error. Your data is safe.</p>
        {import.meta.env.DEV && message && <p className="mt-2 break-words font-mono text-xs text-red-600">{message}</p>}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => (onReset ? onReset() : window.location.reload())}>Try again</Button>
        <Link to="/app/dashboard" onClick={onReset}
              className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-4 text-sm font-medium text-white hover:bg-primary-700">
          Go to dashboard
        </Link>
      </div>
    </div>
  )
}

/** `errorElement` for the data router: render errors and lazy-chunk failures land here. */
export function RouteError() {
  const error = useRouteError()
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />
  return <ErrorFallback error={error} />
}

/** Class boundary for errors outside the router tree (e.g. layout chrome). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown) { return { error } }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error(error, info.componentStack)
  }

  render() {
    if (this.state.error) return <ErrorFallback error={this.state.error} onReset={() => this.setState({ error: null })} />
    return this.props.children
  }
}
