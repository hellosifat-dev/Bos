import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { clsx } from 'clsx'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { useAuthStore } from '@/stores/authStore'

export function AppLayout() {
  const [collapsed, setCollapsed]       = useState(false)
  const [mobileOpen, setMobileOpen]     = useState(false)
  const { pathname } = useLocation()
  const businessId = useAuthStore((s) => s.currentBusiness?.id ?? 'none')

  // Close the mobile drawer whenever the user navigates.
  useEffect(() => { setMobileOpen(false) }, [pathname])

  return (
    <div className="min-h-screen bg-gray-50">
      <Sidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed((c) => !c)}
        onExpand={() => setCollapsed(false)}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      {/* Main content */}
      <div className={clsx(
        'flex flex-col min-h-screen transition-all duration-300',
        collapsed ? 'lg:pl-[68px]' : 'lg:pl-64'
      )}>
        <Header
          onMobileMenuOpen={() => setMobileOpen(true)}
          sidebarCollapsed={collapsed}
        />

        {/* Page content. Keyed on the business so pages (and money formatting) re-mount with the new context. */}
        <main className="flex-1 pt-16">
          <div className="p-4 sm:p-6" key={businessId}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
