import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Users, Settings, ChevronDown, ChevronRight, Building2, Shield, FileText, X, Menu,
  Package, Layers, Tags, Ruler, Warehouse, Boxes, Lock, ShoppingCart, CreditCard, ClipboardList, UserCheck,
  Briefcase, Network, BadgeCheck, CalendarCheck, CalendarOff, Banknote,
  Calculator, Receipt, BookOpen, NotebookPen, BarChart3, LayoutGrid, Inbox, ToggleRight,
  Truck, FileSpreadsheet, Factory, PieChart, Handshake, Kanban, UserPlus, ListChecks, FileSignature,
  Megaphone, Ticket, UsersRound, Send, Gift, HandCoins, Wallet,
  Sun, FolderKanban, CheckSquare, Timer, Newspaper, CalendarDays, FolderOpen, Monitor, Clock, LifeBuoy, UtensilsCrossed, ChefHat, CalendarClock,
} from 'lucide-react'
import { clsx } from 'clsx'
import { useAuthStore } from '@/stores/authStore'
import { hasPermission } from '@/utils/permissions'

export interface NavItem {
  label: string
  icon: React.ElementType
  href?: string
  children?: NavItem[]
  module?: string
}

// Items appear only when the user holds `<module>.view`; empty groups are hidden.
// A switched-off app takes its permissions with it, so its items disappear too.
export const navItems: NavItem[] = [
  { label: 'Apps', icon: LayoutGrid, href: '/app/home' },
  { label: 'Dashboard', icon: LayoutDashboard, href: '/app/dashboard' },
  { label: 'My work', icon: Sun, href: '/app/my-work' },
  { label: 'Approvals', icon: Inbox, href: '/app/approvals' },
  {
    label: 'Office', icon: Building2, children: [
      { label: 'Projects', icon: FolderKanban, href: '/app/projects', module: 'projects' },
      { label: 'Tasks', icon: CheckSquare, href: '/app/tasks', module: 'tasks' },
      { label: 'Timesheet', icon: Timer, href: '/app/timesheet', module: 'tasks' },
      { label: 'Notice board', icon: Newspaper, href: '/app/notices', module: 'notices' },
      { label: 'Calendar', icon: CalendarDays, href: '/app/calendar', module: 'calendar' },
      { label: 'Documents', icon: FolderOpen, href: '/app/documents', module: 'documents' },
      { label: 'Assets', icon: Monitor, href: '/app/assets', module: 'assets' },
    ],
  },
  {
    label: 'Sales', icon: ShoppingCart, children: [
      { label: 'POS', icon: CreditCard, href: '/app/pos', module: 'pos' },
      { label: 'Orders', icon: ClipboardList, href: '/app/orders', module: 'orders' },
      { label: 'Customers', icon: UserCheck, href: '/app/customers', module: 'customers' },
      { label: 'Quotations', icon: FileSignature, href: '/app/quotations', module: 'quotations' },
      { label: 'Money owed', icon: Wallet, href: '/app/receivables', module: 'payments' },
    ],
  },
  {
    label: 'CRM', icon: Handshake, children: [
      { label: 'Deals', icon: Kanban, href: '/app/crm/deals', module: 'crm' },
      { label: 'Leads', icon: UserPlus, href: '/app/crm/leads', module: 'crm' },
      { label: 'Follow-ups', icon: ListChecks, href: '/app/crm/activities', module: 'crm' },
      { label: 'Pipeline report', icon: PieChart, href: '/app/crm/report', module: 'crm' },
    ],
  },
  {
    label: 'Marketing', icon: Megaphone, children: [
      { label: 'Coupons', icon: Ticket, href: '/app/marketing/coupons', module: 'marketing' },
      { label: 'Customer lists', icon: UsersRound, href: '/app/marketing/segments', module: 'marketing' },
      { label: 'Campaigns', icon: Send, href: '/app/marketing/campaigns', module: 'marketing' },
      { label: 'Loyalty points', icon: Gift, href: '/app/marketing/loyalty', module: 'loyalty' },
    ],
  },
  {
    label: 'Restaurant', icon: UtensilsCrossed, children: [
      { label: 'Floor', icon: UtensilsCrossed, href: '/app/floor', module: 'tables' },
      { label: 'Kitchen', icon: ChefHat, href: '/app/kitchen', module: 'kitchen' },
    ],
  },
  { label: 'Appointments', icon: CalendarClock, href: '/app/appointments', module: 'appointments' },
  {
    label: 'Wholesale', icon: Truck, children: [
      { label: 'Deliveries', icon: Truck, href: '/app/deliveries', module: 'delivery' },
      { label: 'Price lists', icon: Tags, href: '/app/price-lists', module: 'price_lists' },
    ],
  },
  { label: 'Production', icon: Factory, href: '/app/production', module: 'manufacturing' },
  { label: 'Support desk', icon: LifeBuoy, href: '/app/support', module: 'support' },
  {
    label: 'Products', icon: Package, children: [
      { label: 'Product list', icon: Package, href: '/app/products', module: 'products' },
      { label: 'Categories', icon: Layers, href: '/app/categories', module: 'categories' },
      { label: 'Brands', icon: Tags, href: '/app/brands', module: 'brands' },
      { label: 'Units', icon: Ruler, href: '/app/units', module: 'products' },
    ],
  },
  {
    label: 'Inventory', icon: Warehouse, children: [
      { label: 'Stock', icon: Boxes, href: '/app/inventory', module: 'inventory' },
      { label: 'Warehouses', icon: Warehouse, href: '/app/warehouses', module: 'warehouses' },
    ],
  },
  {
    label: 'Purchasing', icon: Truck, children: [
      { label: 'Purchase orders', icon: ClipboardList, href: '/app/purchase-orders', module: 'purchasing' },
      { label: 'Bills', icon: FileSpreadsheet, href: '/app/bills', module: 'purchasing' },
      { label: 'Suppliers', icon: Factory, href: '/app/suppliers', module: 'suppliers' },
      { label: 'Purchase reports', icon: PieChart, href: '/app/purchase-reports', module: 'purchasing' },
    ],
  },
  {
    label: 'HR', icon: Briefcase, children: [
      { label: 'Employees', icon: Users, href: '/app/employees', module: 'employees' },
      { label: 'Departments', icon: Network, href: '/app/departments', module: 'employees' },
      { label: 'Designations', icon: BadgeCheck, href: '/app/designations', module: 'employees' },
      { label: 'Attendance', icon: CalendarCheck, href: '/app/attendance', module: 'attendance' },
      { label: 'Leave', icon: CalendarOff, href: '/app/leave', module: 'leave' },
      { label: 'Shifts and roster', icon: Clock, href: '/app/shifts', module: 'shifts' },
      { label: 'Payroll', icon: Banknote, href: '/app/payroll', module: 'payroll' },
      { label: 'Commission', icon: HandCoins, href: '/app/commission', module: 'commission' },
    ],
  },
  {
    label: 'Accounting', icon: Calculator, children: [
      { label: 'Expenses', icon: Receipt, href: '/app/expenses', module: 'expenses' },
      { label: 'Chart of accounts', icon: BookOpen, href: '/app/accounts', module: 'accounting' },
      { label: 'Journal', icon: NotebookPen, href: '/app/journal', module: 'accounting' },
      { label: 'Reports', icon: BarChart3, href: '/app/reports', module: 'reports' },
    ],
  },
  {
    label: 'Settings', icon: Settings, children: [
      { label: 'Businesses', icon: Building2, href: '/app/businesses' },
      { label: 'Apps', icon: ToggleRight, href: '/app/settings/apps' },
      { label: 'Branches', icon: Building2, href: '/app/branches', module: 'branches' },
      { label: 'Users', icon: Users, href: '/app/users', module: 'users' },
      { label: 'Roles', icon: Shield, href: '/app/roles', module: 'roles' },
      { label: 'Audit log', icon: FileText, href: '/app/audit-logs', module: 'audit_logs' },
      { label: 'Security', icon: Lock, href: '/app/settings/security' },
    ],
  },
]

function visibleItems(items: NavItem[], permissions: string[]): NavItem[] {
  const allowed = (i: NavItem) => !i.module || hasPermission(permissions, `${i.module}.view`)
  return items
    .map((i) => (i.children ? { ...i, children: i.children.filter(allowed) } : i))
    .filter((i) => (i.children ? i.children.length > 0 : allowed(i)))
}

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  /** Expand a collapsed sidebar (used when a group is clicked while collapsed). */
  onExpand: () => void
  mobileOpen: boolean
  onMobileClose: () => void
}

function NavItemComponent({ item, collapsed, onExpand }: { item: NavItem; collapsed: boolean; onExpand: () => void }) {
  const location = useLocation()
  const [open, setOpen] = useState(() =>
    item.children?.some((c) => c.href && location.pathname.startsWith(c.href)) ?? false
  )

  if (item.href) {
    return (
      <NavLink
        to={item.href}
        className={({ isActive }) =>
          clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors group',
            isActive
              ? 'bg-primary-50 text-primary-700'
              : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
          )
        }
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? item.label : undefined}
      >
        <item.icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
      </NavLink>
    )
  }

  if (item.children) {
    const isActive = item.children.some((c) => c.href && location.pathname.startsWith(c.href))
    const groupId = `nav-group-${item.label.toLowerCase().replace(/\s+/g, '-')}`
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            // Collapsed: expand the sidebar and show this group's children instead of doing nothing.
            if (collapsed) { onExpand(); setOpen(true) } else setOpen((o) => !o)
          }}
          aria-expanded={!collapsed && open}
          aria-controls={groupId}
          aria-label={collapsed ? item.label : undefined}
          className={clsx(
            'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
            isActive ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
          )}
          title={collapsed ? item.label : undefined}
        >
          <item.icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="flex-1 truncate text-left">{item.label}</span>
              {open ? <ChevronDown className="h-3 w-3" aria-hidden="true" /> : <ChevronRight className="h-3 w-3" aria-hidden="true" />}
            </>
          )}
        </button>
        {!collapsed && open && (
          <div id={groupId} className="ml-4 mt-1 space-y-0.5 border-l-2 border-gray-100 pl-3">
            {item.children.map((child) => (
              <NavItemComponent key={child.label} item={child} collapsed={false} onExpand={onExpand} />
            ))}
          </div>
        )}
      </div>
    )
  }

  return null
}

export function Sidebar({ collapsed: collapsedDesktop, onToggle, onExpand, mobileOpen, onMobileClose }: SidebarProps) {
  const permissions = useAuthStore((s) => s.permissions)
  // The mobile drawer is always shown expanded.
  const collapsed = collapsedDesktop && !mobileOpen
  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={onMobileClose} aria-hidden="true" />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Main navigation"
        className={clsx(
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-white border-r border-gray-200 transition-all duration-300',
          collapsed ? 'w-[68px]' : 'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Logo */}
        <div className="flex h-16 items-center justify-between border-b border-gray-200 px-3">
          {!collapsed && (
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-primary-600 flex items-center justify-center">
                <span className="text-white font-bold text-sm">B</span>
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">BOS</p>
                <p className="text-xs text-gray-500">Business OS</p>
              </div>
            </div>
          )}
          {collapsed && (
            <div className="mx-auto h-8 w-8 rounded-lg bg-primary-600 flex items-center justify-center">
              <span className="text-white font-bold text-sm">B</span>
            </div>
          )}
          <div className="flex items-center">
            <button
              type="button"
              onClick={onToggle}
              aria-label={collapsedDesktop ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsedDesktop}
              className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close menu"
              className="flex lg:hidden h-7 w-7 items-center justify-center rounded-md text-gray-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
          {visibleItems(navItems, permissions).map((item) => (
            <NavItemComponent key={item.label} item={item} collapsed={collapsed} onExpand={onExpand} />
          ))}
        </nav>
      </aside>
    </>
  )
}
