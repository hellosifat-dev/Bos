import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'react-hot-toast'
import App from './App'
import { queryClient } from './lib/queryClient'
import { removeLegacyKeys, startTabSync } from './lib/session'
import { setUnauthorizedHandler } from './api/client'
import { router } from './routes'
import './index.css'

// Older builds duplicated the auth store into bos_* keys; the persisted store is now the only source.
removeLegacyKeys()
// Keep this tab in step with logins / logouts / business switches in other tabs.
startTabSync()
// Expired or revoked token: go to /login through the router and come back afterwards.
setUnauthorizedHandler(({ from }) => {
  void router.navigate('/login', { replace: true, state: { from } })
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: { fontFamily: 'Inter, sans-serif', fontSize: '14px' },
        }}
      />
    </QueryClientProvider>
  </React.StrictMode>
)
