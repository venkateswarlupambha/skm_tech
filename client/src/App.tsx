import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/AppLayout';
import { LoadingSpinner } from './components/UI';
import { TeamwareLogo } from './components/TeamwareLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useFreeModeStatus } from './hooks/useFreeMode';
const LandingPage = React.lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const LoginPage = React.lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const SignupPage = React.lazy(() => import('./pages/SignupPage').then((m) => ({ default: m.SignupPage })));
const SetPasswordPage = React.lazy(() => import('./pages/SetPasswordPage').then((m) => ({ default: m.SetPasswordPage })));
const ForgotPasswordPage = React.lazy(() => import('./pages/SetPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const HelpPage = React.lazy(() => import('./pages/HelpPage').then((m) => ({ default: m.HelpPage })));

// Company-wide screens (owner / admin / manager)
const AdminDashboardPage = React.lazy(() => import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AdminEmployeesPage = React.lazy(() => import('./pages/admin/AdminEmployeesPage').then((m) => ({ default: m.AdminEmployeesPage })));
const AdminEmployeeDetailPage = React.lazy(() => import('./pages/admin/AdminEmployeeDetailPage').then((m) => ({ default: m.AdminEmployeeDetailPage })));
const AdminHiringPage = React.lazy(() => import('./pages/admin/AdminHiringPage').then((m) => ({ default: m.AdminHiringPage })));
const AdminAttendancePage = React.lazy(() => import('./pages/admin/AdminAttendancePage').then((m) => ({ default: m.AdminAttendancePage })));
const AdminLoginActivityPage = React.lazy(() => import('./pages/admin/AdminLoginActivityPage').then((m) => ({ default: m.AdminLoginActivityPage })));
const AdminCalendarPage = React.lazy(() => import('./pages/admin/AdminCalendarPage').then((m) => ({ default: m.AdminCalendarPage })));
const AdminTimesheetsPage = React.lazy(() => import('./pages/admin/AdminTimesheetsPage').then((m) => ({ default: m.AdminTimesheetsPage })));
const AdminLeavePage = React.lazy(() => import('./pages/admin/AdminLeavePage').then((m) => ({ default: m.AdminLeavePage })));
const AdminTasksPage = React.lazy(() => import('./pages/admin/AdminTasksPage').then((m) => ({ default: m.AdminTasksPage })));
const AdminDocumentsPage = React.lazy(() => import('./pages/admin/AdminDocumentsPage').then((m) => ({ default: m.AdminDocumentsPage })));
const AdminVerificationPage = React.lazy(() => import('./pages/admin/AdminVerificationPage').then((m) => ({ default: m.AdminVerificationPage })));
const AdminPayslipsPage = React.lazy(() => import('./pages/admin/AdminPayslipsPage').then((m) => ({ default: m.AdminPayslipsPage })));
const AdminNotificationsPage = React.lazy(() => import('./pages/admin/AdminNotificationsPage').then((m) => ({ default: m.AdminNotificationsPage })));
const AdminSupportPage = React.lazy(() => import('./pages/admin/AdminSupportPage').then((m) => ({ default: m.AdminSupportPage })));
const AdminReportsPage = React.lazy(() => import('./pages/admin/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage })));
const AdminAuditLogsPage = React.lazy(() => import('./pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })));
const AdminSettingsPage = React.lazy(() => import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));
const AdminApprovalsPage = React.lazy(() => import('./pages/admin/AdminApprovalsPage').then((m) => ({ default: m.AdminApprovalsPage })));
const AdminImportPage = React.lazy(() => import('./pages/admin/AdminImportPage').then((m) => ({ default: m.AdminImportPage })));
const AdminBillingPage = React.lazy(() => import('./pages/admin/AdminBillingPage').then((m) => ({ default: m.AdminBillingPage })));
const DemoCheckoutPage = React.lazy(() => import('./pages/admin/DemoBillingPage').then((m) => ({ default: m.DemoCheckoutPage })));
const DemoPortalPage = React.lazy(() => import('./pages/admin/DemoBillingPage').then((m) => ({ default: m.DemoPortalPage })));

// "My space" self-service screens (every employee, including admins)
const EmployeeDashboardPage = React.lazy(() => import('./pages/employee/EmployeeDashboardPage').then((m) => ({ default: m.EmployeeDashboardPage })));
const SecurityPage = React.lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const EmployeeProfilePage = React.lazy(() => import('./pages/employee/EmployeeProfilePage').then((m) => ({ default: m.EmployeeProfilePage })));
const EmployeeAttendancePage = React.lazy(() => import('./pages/employee/EmployeeAttendancePage').then((m) => ({ default: m.EmployeeAttendancePage })));
const EmployeeLoginActivityPage = React.lazy(() => import('./pages/employee/EmployeeLoginActivityPage').then((m) => ({ default: m.EmployeeLoginActivityPage })));
const EmployeeRotaPage = React.lazy(() => import('./pages/employee/EmployeeRotaPage').then((m) => ({ default: m.EmployeeRotaPage })));
const EmployeeTasksPage = React.lazy(() => import('./pages/employee/EmployeeTasksPage').then((m) => ({ default: m.EmployeeTasksPage })));
const EmployeeLeavePage = React.lazy(() => import('./pages/employee/EmployeeLeavePage').then((m) => ({ default: m.EmployeeLeavePage })));
const EmployeeDocumentsPage = React.lazy(() => import('./pages/employee/EmployeeDocumentsPage').then((m) => ({ default: m.EmployeeDocumentsPage })));
const EmployeePayslipsPage = React.lazy(() => import('./pages/employee/EmployeePayslipsPage').then((m) => ({ default: m.EmployeePayslipsPage })));
const EmployeeNotificationsPage = React.lazy(() => import('./pages/employee/EmployeeNotificationsPage').then((m) => ({ default: m.EmployeeNotificationsPage })));
const EmployeeSupportPage = React.lazy(() => import('./pages/employee/EmployeeSupportPage').then((m) => ({ default: m.EmployeeSupportPage })));
const ContactSupportPage = React.lazy(() => import('./pages/support/ContactSupportPage').then((m) => ({ default: m.ContactSupportPage })));
const PlatformConsolePage = React.lazy(() => import('./pages/support/PlatformConsolePage').then((m) => ({ default: m.PlatformConsolePage })));

/**
 * One workspace for everyone. Routes are plain and role-based:
 *   /dashboard, /people, /hiring, /approvals …  company-wide (managers+)
 *   /my, /my/leave, /my/payslips …              your own records
 * Old /admin/* and /employee/* links redirect to the new routes.
 */

/** Checkout and portal pages only exist while paid billing is on; in free mode they go back to the plan page. */
function PaidOnly({ children }: { children: React.ReactNode }) {
  const free = useFreeModeStatus();
  if (free === null) return <LoadingSpinner label="Loading…" />;
  return free ? <Navigate to="/billing" replace /> : <>{children}</>;
}

function Lazy({ children }: { children: React.ReactNode }) {
  return (
    <React.Suspense fallback={<LoadingSpinner label="Loading…" />}>
      {children}
    </React.Suspense>
  );
}

function Protected({
  requireManage = false,
  requireOwnerOrAdmin = false,
  children,
}: {
  requireManage?: boolean;
  requireOwnerOrAdmin?: boolean;
  children: React.ReactNode;
}) {
  const { user, loading, canManagePeople, isOwnerOrAdmin } = useAuth();
  if (loading) return <LoadingSpinner label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (requireManage && !canManagePeople) return <Navigate to="/dashboard" replace />;
  if (requireOwnerOrAdmin && !isOwnerOrAdmin) return <Navigate to="/dashboard" replace />;
  return (
    <AppLayout>
      <Lazy>{children}</Lazy>
    </AppLayout>
  );
}

/** Help is readable signed-out (landing footer) and role-aware signed-in. */
function HelpRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingSpinner label="Loading…" />;
  if (user) {
    return (
      <AppLayout>
        <Lazy><HelpPage /></Lazy>
      </AppLayout>
    );
  }
  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between">
        <a href="/" aria-label="Teamware home"><TeamwareLogo size={32} wordmarkClassName="text-[16px]" /></a>
        <span className="flex gap-4 text-sm font-medium">
          <a href="/login" className="text-slate-600 hover:text-slate-900">Sign in</a>
          <a href="/signup" className="text-brand hover:underline">Create company</a>
        </span>
      </header>
      <main className="p-4 sm:p-6 lg:p-8 max-w-[1100px] mx-auto">
        <Lazy><HelpPage /></Lazy>
      </main>
    </div>
  );
}

function DashboardHome() {
  const { canManagePeople } = useAuth();
  return canManagePeople ? <AdminDashboardPage /> : <EmployeeDashboardPage />;
}

function NotificationsHome() {
  const { canManagePeople } = useAuth();
  return canManagePeople ? <AdminNotificationsPage /> : <EmployeeNotificationsPage />;
}

function LegacyEmployeeRedirect() {
  const { id } = useParams();
  return <Navigate to={`/people/${id}`} replace />;
}

const LEGACY_REDIRECTS: Array<[string, string]> = [
  ['/admin/dashboard', '/dashboard'],
  ['/admin/employees', '/people'],
  ['/admin/hiring', '/hiring'],
  ['/admin/approvals', '/approvals'],
  ['/admin/import', '/import'],
  ['/admin/attendance', '/attendance'],
  ['/admin/login-activity', '/login-activity'],
  ['/admin/calendar', '/calendar'],
  ['/admin/timesheets', '/timesheets'],
  ['/admin/leave', '/leave'],
  ['/admin/tasks', '/tasks'],
  ['/admin/documents', '/documents'],
  ['/admin/payslips', '/payslips'],
  ['/admin/notifications', '/notifications'],
  ['/admin/support', '/support'],
  ['/admin/reports', '/reports'],
  ['/admin/verification', '/verification'],
  ['/admin/audit-logs', '/audit-logs'],
  ['/admin/settings', '/settings'],
  ['/employee/dashboard', '/my'],
  ['/employee/profile', '/my/profile'],
  ['/employee/attendance', '/my/attendance'],
  ['/employee/login-activity', '/my/login-activity'],
  ['/employee/rota', '/my/rota'],
  ['/employee/tasks', '/my/tasks'],
  ['/employee/leave', '/my/leave'],
  ['/employee/documents', '/my/documents'],
  ['/employee/payslips', '/my/payslips'],
  ['/employee/notifications', '/notifications'],
  ['/employee/support', '/my/support'],
];

export function App() {
  return (
    <ErrorBoundary>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/" element={<Lazy><LandingPage /></Lazy>} />
          <Route path="/pricing" element={<Lazy><LandingPage /></Lazy>} />
          <Route path="/login" element={<Lazy><LoginPage /></Lazy>} />
          <Route path="/signup" element={<Lazy><SignupPage /></Lazy>} />
          <Route path="/set-password" element={<Lazy><SetPasswordPage /></Lazy>} />
          <Route path="/forgot-password" element={<Lazy><ForgotPasswordPage /></Lazy>} />

          {/* Help Centre — public, role-aware when signed in */}
          <Route path="/help" element={<HelpRoute />} />
          <Route path="/help/:slug" element={<HelpRoute />} />

          {/* Everyone */}
          <Route path="/dashboard" element={<Protected><DashboardHome /></Protected>} />
          <Route path="/contact-support" element={<Protected><ContactSupportPage /></Protected>} />
          <Route path="/platform/support" element={<Protected><PlatformConsolePage /></Protected>} />
          <Route path="/notifications" element={<Protected><NotificationsHome /></Protected>} />

          {/* Company-wide (owner / admin / manager) */}
          <Route path="/people" element={<Protected requireManage><AdminEmployeesPage /></Protected>} />
          <Route path="/people/:id" element={<Protected requireManage><AdminEmployeeDetailPage /></Protected>} />
          <Route path="/hiring" element={<Protected requireManage><AdminHiringPage /></Protected>} />
          <Route path="/approvals" element={<Protected requireManage><AdminApprovalsPage /></Protected>} />
          <Route path="/attendance" element={<Protected requireManage><AdminAttendancePage /></Protected>} />
          <Route path="/calendar" element={<Protected requireManage><AdminCalendarPage /></Protected>} />
          <Route path="/timesheets" element={<Protected requireManage><AdminTimesheetsPage /></Protected>} />
          <Route path="/leave" element={<Protected requireManage><AdminLeavePage /></Protected>} />
          <Route path="/tasks" element={<Protected requireManage><AdminTasksPage /></Protected>} />
          <Route path="/documents" element={<Protected requireManage><AdminDocumentsPage /></Protected>} />
          <Route path="/payslips" element={<Protected requireManage><AdminPayslipsPage /></Protected>} />
          <Route path="/support" element={<Protected requireManage><AdminSupportPage /></Protected>} />
          <Route path="/reports" element={<Protected requireManage><AdminReportsPage /></Protected>} />
          <Route path="/verification" element={<Protected requireManage><AdminVerificationPage /></Protected>} />
          <Route path="/login-activity" element={<Protected requireManage><AdminLoginActivityPage /></Protected>} />
          <Route path="/audit-logs" element={<Protected requireManage><AdminAuditLogsPage /></Protected>} />

          {/* Owner / admin only */}
          <Route path="/import" element={<Protected requireOwnerOrAdmin><AdminImportPage /></Protected>} />
          <Route path="/settings" element={<Protected requireOwnerOrAdmin><AdminSettingsPage /></Protected>} />
          <Route path="/billing" element={<Protected requireOwnerOrAdmin><AdminBillingPage /></Protected>} />
          <Route path="/company/billing" element={<Protected requireOwnerOrAdmin><AdminBillingPage /></Protected>} />
          <Route path="/billing/demo-checkout" element={<Protected requireOwnerOrAdmin><PaidOnly><DemoCheckoutPage /></PaidOnly></Protected>} />
          <Route path="/billing/demo-portal" element={<Protected requireOwnerOrAdmin><PaidOnly><DemoPortalPage /></PaidOnly></Protected>} />

          {/* My space — your own records, whatever your role */}
          <Route path="/my" element={<Protected><EmployeeDashboardPage /></Protected>} />
          <Route path="/my/profile" element={<Protected><EmployeeProfilePage /></Protected>} />
          <Route path="/my/security" element={<Protected><SecurityPage /></Protected>} />
          <Route path="/my/attendance" element={<Protected><EmployeeAttendancePage /></Protected>} />
          <Route path="/my/login-activity" element={<Protected><EmployeeLoginActivityPage /></Protected>} />
          <Route path="/my/rota" element={<Protected><EmployeeRotaPage /></Protected>} />
          <Route path="/my/tasks" element={<Protected><EmployeeTasksPage /></Protected>} />
          <Route path="/my/leave" element={<Protected><EmployeeLeavePage /></Protected>} />
          <Route path="/my/documents" element={<Protected><EmployeeDocumentsPage /></Protected>} />
          <Route path="/my/payslips" element={<Protected><EmployeePayslipsPage /></Protected>} />
          <Route path="/my/support" element={<Protected><EmployeeSupportPage /></Protected>} />

          {/* Old portal links keep working */}
          <Route path="/admin/employees/:id" element={<LegacyEmployeeRedirect />} />
          {LEGACY_REDIRECTS.map(([from, to]) => (
            <Route key={from} path={from} element={<Navigate to={to} replace />} />
          ))}

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
    </ErrorBoundary>
  );
}
