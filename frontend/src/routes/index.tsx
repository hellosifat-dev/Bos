import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, useParams } from 'react-router-dom'
import { AuthLayout }  from '@/components/layout/AuthLayout'
import { AppLayout }   from '@/components/layout/AppLayout'
import { AuthGate, PrivateRoute } from './PrivateRoute'
import { PageSpinner }  from '@/components/ui/Spinner'
import { RouteError } from '@/components/errors/RouteError'
import { NotFoundPage, StandaloneNotFound } from '@/components/errors/NotFoundPage'

// ─── Auth pages (small, no lazy needed) ────────────────────────────────────
import { LoginPage }          from '@/pages/auth/LoginPage'
import { RegisterPage }       from '@/pages/auth/RegisterPage'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage'
import { OtpVerifyPage }       from '@/pages/auth/OtpVerifyPage'
import { TwoFactorPage }       from '@/pages/auth/TwoFactorPage'
import { ResetPasswordPage }   from '@/pages/auth/ResetPasswordPage'

// ─── App pages (lazy) ───────────────────────────────────────────────────────
const DashboardPage         = lazy(() => import('@/pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const BusinessListPage      = lazy(() => import('@/pages/business/BusinessListPage').then((m) => ({ default: m.BusinessListPage })))
const BusinessCreatePage    = lazy(() => import('@/pages/business/BusinessCreatePage').then((m) => ({ default: m.BusinessCreatePage })))
const BusinessSettingsPage  = lazy(() => import('@/pages/business/BusinessSettingsPage').then((m) => ({ default: m.BusinessSettingsPage })))
const BranchListPage        = lazy(() => import('@/pages/branches/BranchListPage').then((m) => ({ default: m.BranchListPage })))
const BranchCreatePage      = lazy(() => import('@/pages/branches/BranchCreatePage').then((m) => ({ default: m.BranchCreatePage })))
const BranchEditPage        = lazy(() => import('@/pages/branches/BranchEditPage'))
const UserListPage          = lazy(() => import('@/pages/users/UserListPage').then((m) => ({ default: m.UserListPage })))
const UserCreatePage        = lazy(() => import('@/pages/users/UserCreatePage').then((m) => ({ default: m.UserCreatePage })))
const UserEditPage          = lazy(() => import('@/pages/users/UserEditPage'))
const RoleListPage          = lazy(() => import('@/pages/roles/RoleListPage').then((m) => ({ default: m.RoleListPage })))
const RoleCreatePage        = lazy(() => import('@/pages/roles/RoleCreatePage'))
const SecurityPage          = lazy(() => import('@/pages/settings/SecurityPage').then((m) => ({ default: m.SecurityPage })))
const RoleEditPage          = lazy(() => import('@/pages/roles/RoleEditPage'))
const PermissionMatrixPage  = lazy(() => import('@/pages/roles/PermissionMatrixPage').then((m) => ({ default: m.PermissionMatrixPage })))
const lazyNamed = (loader: () => Promise<Record<string, unknown>>, name: string) =>
  lazy(() => loader().then((m) => ({ default: m[name] as React.ComponentType })))
const catalog = () => import('@/pages/catalog/CatalogPages')
const ProductsPage   = lazyNamed(catalog, 'ProductsPage')
const CategoriesPage = lazyNamed(catalog, 'CategoriesPage')
const BrandsPage     = lazyNamed(catalog, 'BrandsPage')
const UnitsPage      = lazyNamed(catalog, 'UnitsPage')
const WarehousesPage = lazyNamed(catalog, 'WarehousesPage')
const sales = () => import('@/pages/sales/OrdersPage')
const OrdersPage      = lazyNamed(sales, 'OrdersPage')
const OrderFormPage   = lazyNamed(() => import('@/pages/sales/OrderFormPage'), 'OrderFormPage')
const OrderDetailPage = lazyNamed(() => import('@/pages/sales/OrderDetailPage'), 'OrderDetailPage')
const PosPage         = lazyNamed(() => import('@/pages/sales/PosPage'), 'PosPage')
const CustomersPage   = lazyNamed(() => import('@/pages/sales/CustomersPage'), 'CustomersPage')
const hr = () => import('@/pages/hr/HrPages')
const EmployeesPage     = lazyNamed(hr, 'EmployeesPage')
const DepartmentsPage   = lazyNamed(hr, 'DepartmentsPage')
const DesignationsPage  = lazyNamed(hr, 'DesignationsPage')
const AttendancePage    = lazyNamed(() => import('@/pages/hr/AttendancePage'), 'AttendancePage')
const LeavePage         = lazyNamed(() => import('@/pages/hr/LeavePage'), 'LeavePage')
const payroll = () => import('@/pages/hr/PayrollPages')
const PayrollPage       = lazyNamed(payroll, 'PayrollPage')
const PayrollDetailPage = lazyNamed(payroll, 'PayrollDetailPage')
const accounts = () => import('@/pages/accounting/AccountsPage')
const AccountsPage = lazyNamed(accounts, 'AccountsPage')
const LedgerPage   = lazyNamed(accounts, 'LedgerPage')
const JournalPage  = lazyNamed(() => import('@/pages/accounting/JournalPage'), 'JournalPage')
const ExpensesPage = lazyNamed(() => import('@/pages/accounting/ExpensesPage'), 'ExpensesPage')
const ReportsPage  = lazyNamed(() => import('@/pages/accounting/ReportsPage'), 'ReportsPage')
const InventoryPage  = lazyNamed(() => import('@/pages/inventory/InventoryPage'), 'InventoryPage')
const purchasing = () => import('@/pages/purchasing')
const PurchaseOrdersPage      = lazyNamed(purchasing, 'PurchaseOrdersPage')
const PurchaseOrderFormPage   = lazyNamed(purchasing, 'PurchaseOrderFormPage')
const PurchaseOrderDetailPage = lazyNamed(purchasing, 'PurchaseOrderDetailPage')
const BillsPage               = lazyNamed(purchasing, 'BillsPage')
const BillDetailPage          = lazyNamed(purchasing, 'BillDetailPage')
const SuppliersPage           = lazyNamed(purchasing, 'SuppliersPage')
const SupplierStatementPage   = lazyNamed(purchasing, 'SupplierStatementPage')
const PurchaseReportsPage     = lazyNamed(purchasing, 'PurchaseReportsPage')
const crm = () => import('@/pages/crm')
const DealsBoardPage = lazyNamed(crm, 'DealsBoardPage')
const ProjectsPage      = lazyNamed(() => import('@/pages/office/ProjectsPage'), 'ProjectsPage')
const ProjectDetailPage = lazyNamed(() => import('@/pages/office/ProjectsPage'), 'ProjectDetailPage')
const TasksPage         = lazyNamed(() => import('@/pages/office/TasksPage'), 'TasksPage')
const TaskDetailPage    = lazyNamed(() => import('@/pages/office/TasksPage'), 'TaskDetailPage')
const TimesheetPage     = lazyNamed(() => import('@/pages/office/TasksPage'), 'TimesheetPage')
const NoticesPage       = lazyNamed(() => import('@/pages/office/NoticesPage'), 'NoticesPage')
const NoticeDetailPage  = lazyNamed(() => import('@/pages/office/NoticesPage'), 'NoticeDetailPage')
const CalendarPage      = lazyNamed(() => import('@/pages/office/CalendarPage'), 'CalendarPage')
const DocumentsPage     = lazyNamed(() => import('@/pages/office/DocumentsPage'), 'DocumentsPage')
const AssetsPage        = lazyNamed(() => import('@/pages/office/AssetsPage'), 'AssetsPage')
const AssetDetailPage   = lazyNamed(() => import('@/pages/office/AssetsPage'), 'AssetDetailPage')
const ShiftsPage        = lazyNamed(() => import('@/pages/office/ShiftsPage'), 'ShiftsPage')
const MyWorkPage        = lazyNamed(() => import('@/pages/office/MyWorkPage'), 'MyWorkPage')
const SupportPage         = lazyNamed(() => import('@/pages/support/SupportPage'), 'SupportPage')
const TicketDetailPage    = lazyNamed(() => import('@/pages/support/SupportPage'), 'TicketDetailPage')
const MyRequestsPage      = lazyNamed(() => import('@/pages/support/MyRequestsPage'), 'MyRequestsPage')
const MyRequestDetailPage = lazyNamed(() => import('@/pages/support/MyRequestsPage'), 'MyRequestDetailPage')
const FloorPage           = lazyNamed(() => import('@/pages/restaurant/FloorPage'), 'FloorPage')
const TabPage             = lazyNamed(() => import('@/pages/restaurant/TabPage'), 'TabPage')
const KitchenPage         = lazyNamed(() => import('@/pages/restaurant/KitchenPage'), 'KitchenPage')
const AppointmentsPage    = lazyNamed(() => import('@/pages/appointments/AppointmentsPage'), 'AppointmentsPage')
const ProductionPage      = lazyNamed(() => import('@/pages/production/ProductionPage'), 'ProductionPage')
const ProductionRunPage   = lazyNamed(() => import('@/pages/production/ProductionPage'), 'ProductionRunPage')
const PriceListsPage      = lazyNamed(() => import('@/pages/wholesale/PriceListsPage'), 'PriceListsPage')
const DeliveriesPage      = lazyNamed(() => import('@/pages/wholesale/DeliveriesPage'), 'DeliveriesPage')
const DealDetailPage = lazyNamed(crm, 'DealDetailPage')
const LeadsPage      = lazyNamed(crm, 'LeadsPage')
const ActivitiesPage = lazyNamed(crm, 'ActivitiesPage')
const CrmReportPage  = lazyNamed(crm, 'CrmReportPage')
const quotations = () => import('@/pages/quotations')
const QuotationsPage      = lazyNamed(quotations, 'QuotationsPage')
const QuotationFormPage   = lazyNamed(quotations, 'QuotationFormPage')
const QuotationDetailPage = lazyNamed(quotations, 'QuotationDetailPage')
const marketing = () => import('@/pages/marketing')
const CouponsPage   = lazyNamed(marketing, 'CouponsPage')
const SegmentsPage  = lazyNamed(marketing, 'SegmentsPage')
const CampaignsPage = lazyNamed(marketing, 'CampaignsPage')
const LoyaltyPage   = lazyNamed(marketing, 'LoyaltyPage')
const CustomerDetailPage = lazyNamed(() => import('@/pages/sales/CustomerDetailPage'), 'CustomerDetailPage')
const ReceivablesPage    = lazyNamed(() => import('@/pages/sales/ReceivablesPage'), 'ReceivablesPage')
const CommissionPage     = lazyNamed(() => import('@/pages/hr/CommissionPage'), 'CommissionPage')
const AppsHomePage     = lazyNamed(() => import('@/pages/home/AppsHomePage'), 'AppsHomePage')
const ApprovalsPage    = lazyNamed(() => import('@/pages/approvals/ApprovalsPage'), 'ApprovalsPage')
const AppsSettingsPage = lazyNamed(() => import('@/pages/settings/AppsSettingsPage'), 'AppsSettingsPage')

/** Route element guarded by a permission slug. */
const guard = (permission: string, el: React.ReactNode) => (
  <PrivateRoute permission={permission}><Wrap>{el}</Wrap></PrivateRoute>
)

const AuditLogPage          = lazy(() => import('@/pages/audit/AuditLogPage').then((m) => ({ default: m.AuditLogPage })))

const Wrap = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<PageSpinner />}>{children}</Suspense>
)

export const router = createBrowserRouter([
  // ── Public auth routes ────────────────────────────────────────────────────
  {
    element: <AuthLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/login',           element: <LoginPage /> },
      { path: '/register',        element: <RegisterPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/verify-otp',      element: <OtpVerifyPage /> },
      { path: '/two-factor',      element: <TwoFactorPage /> },
      { path: '/reset-password',  element: <ResetPasswordPage /> },
    ],
  },

  // ── Protected app routes ──────────────────────────────────────────────────
  {
    path: '/app',
    element: (
      <AuthGate>
        <AppLayout />
      </AuthGate>
    ),
    // Errors outside the page area (e.g. the layout itself) replace the whole screen.
    errorElement: <RouteError />,
    children: [
      {
      // Pathless layout route: page errors and failed lazy chunks render inside the app shell.
      errorElement: <RouteError />,
      children: [
      { index: true, element: <Navigate to="/app/home" replace /> },
      { path: 'home',      element: <Wrap><AppsHomePage /></Wrap> },
      { path: 'approvals', element: <Wrap><ApprovalsPage /></Wrap> },
      { path: 'my-work',   element: <Wrap><MyWorkPage /></Wrap> },
      { path: 'my-requests',     element: <Wrap><MyRequestsPage /></Wrap> },
      { path: 'my-requests/:id', element: <Wrap><MyRequestDetailPage /></Wrap> },

      {
        path: 'dashboard',
        element: <Wrap><DashboardPage /></Wrap>,
      },

      // Businesses
      {
        path: 'businesses',
        element: <Wrap><BusinessListPage /></Wrap>,
      },
      {
        path: 'businesses/new',
        element: <Wrap><BusinessCreatePage /></Wrap>,
      },
      {
        // Access (owner or businesses.edit) is checked on the page and enforced by the API.
        path: 'businesses/:id/settings',
        element: <Wrap><BusinessSettingsPage /></Wrap>,
      },

      // Branches (scoped to current business via store)
      {
        path: 'branches',
        element: (
          <PrivateRoute permission="branches.view">
            <Wrap><BranchListPage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'branches/new',
        element: (
          <PrivateRoute permission="branches.create">
            <Wrap><BranchCreatePage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'branches/:id/edit',
        element: (
          <PrivateRoute permission="branches.edit">
            <Wrap><BranchEditPage /></Wrap>
          </PrivateRoute>
        ),
      },

      // Users
      {
        path: 'users',
        element: (
          <PrivateRoute permission="users.view">
            <Wrap><UserListPage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'users/new',
        element: (
          <PrivateRoute permission="users.create">
            <Wrap><UserCreatePage /></Wrap>
          </PrivateRoute>
        ),
      },
      // Older links: user detail / role pages are covered by the edit page.
      { path: 'users/:id',       element: <RedirectToUserEdit /> },
      { path: 'users/:id/roles', element: <RedirectToUserEdit /> },
      {
        path: 'users/:id/edit',
        element: (
          <PrivateRoute permission="users.edit">
            <Wrap><UserEditPage /></Wrap>
          </PrivateRoute>
        ),
      },

      // Roles & permissions
      {
        path: 'roles',
        element: (
          <PrivateRoute permission="roles.view">
            <Wrap><RoleListPage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'roles/new',
        element: (
          <PrivateRoute permission="roles.create">
            <Wrap><RoleCreatePage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'roles/:id/edit',
        element: (
          <PrivateRoute permission="roles.edit">
            <Wrap><RoleEditPage /></Wrap>
          </PrivateRoute>
        ),
      },
      {
        path: 'roles/:id/permissions',
        element: (
          <PrivateRoute permission="roles.edit">
            <Wrap><PermissionMatrixPage /></Wrap>
          </PrivateRoute>
        ),
      },

      // Phase 2 — Products & Inventory
      { path: 'products',   element: guard('products.view', <ProductsPage />) },
      { path: 'categories', element: guard('categories.view', <CategoriesPage />) },
      { path: 'brands',     element: guard('brands.view', <BrandsPage />) },
      { path: 'units',      element: guard('products.view', <UnitsPage />) },
      { path: 'warehouses', element: guard('warehouses.view', <WarehousesPage />) },
      { path: 'inventory',  element: guard('inventory.view', <InventoryPage />) },

      // Phase 3 — Sales & POS
      { path: 'pos',             element: guard('pos.view', <PosPage />) },
      { path: 'orders',          element: guard('orders.view', <OrdersPage />) },
      { path: 'orders/new',      element: guard('orders.create', <OrderFormPage />) },
      { path: 'orders/:id',      element: guard('orders.view', <OrderDetailPage />) },
      { path: 'orders/:id/edit', element: guard('orders.edit', <OrderFormPage />) },
      { path: 'customers',       element: guard('customers.view', <CustomersPage />) },
      { path: 'customers/:id',   element: guard('customers.view', <CustomerDetailPage />) },
      { path: 'receivables',     element: guard('payments.view', <ReceivablesPage />) },
      { path: 'crm/deals',       element: guard('crm.view', <DealsBoardPage />) },
      { path: 'crm/deals/:id',   element: guard('crm.view', <DealDetailPage />) },
      { path: 'crm/leads',       element: guard('crm.view', <LeadsPage />) },
      { path: 'crm/activities',  element: guard('crm.view', <ActivitiesPage />) },
      { path: 'crm/report',      element: guard('crm.view', <CrmReportPage />) },
      { path: 'quotations',          element: guard('quotations.view', <QuotationsPage />) },
      { path: 'quotations/new',      element: guard('quotations.create', <QuotationFormPage />) },
      { path: 'quotations/:id',      element: guard('quotations.view', <QuotationDetailPage />) },
      { path: 'quotations/:id/edit', element: guard('quotations.edit', <QuotationFormPage />) },
      { path: 'marketing/coupons',   element: guard('marketing.view', <CouponsPage />) },
      { path: 'marketing/segments',  element: guard('marketing.view', <SegmentsPage />) },
      { path: 'marketing/campaigns', element: guard('marketing.view', <CampaignsPage />) },
      { path: 'marketing/loyalty',   element: guard('loyalty.view', <LoyaltyPage />) },
      { path: 'commission',          element: guard('commission.view', <CommissionPage />) },
      { path: 'shifts',              element: guard('shifts.view', <ShiftsPage />) },
      { path: 'projects',            element: guard('projects.view', <ProjectsPage />) },
      { path: 'projects/:id',        element: guard('projects.view', <ProjectDetailPage />) },
      { path: 'tasks',               element: guard('tasks.view', <TasksPage />) },
      { path: 'tasks/:id',           element: guard('tasks.view', <TaskDetailPage />) },
      { path: 'timesheet',           element: guard('tasks.view', <TimesheetPage />) },
      { path: 'notices',             element: guard('notices.view', <NoticesPage />) },
      { path: 'notices/:id',         element: guard('notices.view', <NoticeDetailPage />) },
      { path: 'calendar',            element: guard('calendar.view', <CalendarPage />) },
      { path: 'documents',           element: guard('documents.view', <DocumentsPage />) },
      { path: 'assets',              element: guard('assets.view', <AssetsPage />) },
      { path: 'assets/:id',          element: guard('assets.view', <AssetDetailPage />) },
      { path: 'support',             element: guard('support.view', <SupportPage />) },
      { path: 'support/:id',         element: guard('support.view', <TicketDetailPage />) },
      { path: 'floor',               element: guard('tables.view', <FloorPage />) },
      { path: 'floor/tabs/:id',      element: guard('tables.view', <TabPage />) },
      { path: 'kitchen',             element: guard('kitchen.view', <KitchenPage />) },
      { path: 'appointments',        element: guard('appointments.view', <AppointmentsPage />) },
      { path: 'production',          element: guard('manufacturing.view', <ProductionPage />) },
      { path: 'production/:id',      element: guard('manufacturing.view', <ProductionRunPage />) },
      { path: 'price-lists',         element: guard('price_lists.view', <PriceListsPage />) },
      { path: 'deliveries',          element: guard('delivery.view', <DeliveriesPage />) },

      // Purchasing
      { path: 'purchase-orders',          element: guard('purchasing.view', <PurchaseOrdersPage />) },
      { path: 'purchase-orders/new',      element: guard('purchasing.create', <PurchaseOrderFormPage />) },
      { path: 'purchase-orders/:id',      element: guard('purchasing.view', <PurchaseOrderDetailPage />) },
      { path: 'purchase-orders/:id/edit', element: guard('purchasing.edit', <PurchaseOrderFormPage />) },
      { path: 'bills',                    element: guard('purchasing.view', <BillsPage />) },
      { path: 'bills/:id',                element: guard('purchasing.view', <BillDetailPage />) },
      { path: 'suppliers',                element: guard('suppliers.view', <SuppliersPage />) },
      { path: 'suppliers/:id',            element: guard('suppliers.view', <SupplierStatementPage />) },
      { path: 'purchase-reports',         element: guard('purchasing.view', <PurchaseReportsPage />) },

      // Phase 4 — HR & Payroll
      { path: 'employees',    element: guard('employees.view', <EmployeesPage />) },
      { path: 'departments',  element: guard('employees.view', <DepartmentsPage />) },
      { path: 'designations', element: guard('employees.view', <DesignationsPage />) },
      { path: 'attendance',   element: guard('attendance.view', <AttendancePage />) },
      { path: 'leave',        element: guard('leave.view', <LeavePage />) },
      { path: 'payroll',      element: guard('payroll.view', <PayrollPage />) },
      { path: 'payroll/:id',  element: guard('payroll.view', <PayrollDetailPage />) },

      // Phase 5 — Accounting & Reports
      { path: 'accounts',            element: guard('accounting.view', <AccountsPage />) },
      { path: 'accounts/:id/ledger', element: guard('accounting.view', <LedgerPage />) },
      { path: 'journal',             element: guard('accounting.view', <JournalPage />) },
      { path: 'expenses',            element: guard('expenses.view', <ExpensesPage />) },
      { path: 'reports',             element: guard('reports.view', <ReportsPage />) },

      // Account security
      { path: 'settings/security', element: <Wrap><SecurityPage /></Wrap> },
      { path: 'settings/apps',     element: <Wrap><AppsSettingsPage /></Wrap> },

      // Audit logs
      {
        path: 'audit-logs',
        element: (
          <PrivateRoute permission="audit_logs.view">
            <Wrap><AuditLogPage /></Wrap>
          </PrivateRoute>
        ),
      },

      { path: '*', element: <NotFoundPage /> },
      ],
      },
    ],
  },

  // ── Root redirect ─────────────────────────────────────────────────────────
  { path: '/',  element: <Navigate to="/app/home" replace />, errorElement: <RouteError /> },
  { path: '*',  element: <StandaloneNotFound /> },
])

function RedirectToUserEdit() {
  const { id } = useParams()
  return <Navigate to={`/app/users/${id}/edit`} replace />
}
