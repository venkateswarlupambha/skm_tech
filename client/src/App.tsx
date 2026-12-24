import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/AppLayout';
import { LoadingSpinner } from './components/UI';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage, SetPasswordPage } from './pages/SetPasswordPage';

// Admin pages
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminEmployeesPage } from './pages/admin/AdminEmployeesPage';
import { AdminEmployeeDetailPage } from './pages/admin/AdminEmployeeDetailPage';
import { AdminHiringPage } from './pages/admin/AdminHiringPage';
import { AdminAttendancePage } from './pages/admin/AdminAttendancePage';
import { AdminLoginActivityPage } from './pages/admin/AdminLoginActivityPage';
import { AdminCalendarPage } from './pages/admin/AdminCalendarPage';
import { AdminTimesheetsPage } from './pages/admin/AdminTimesheetsPage';
import { AdminLeavePage } from './pages/admin/AdminLeavePage';
import { AdminTasksPage } from './pages/admin/AdminTasksPage';
import { AdminDocumentsPage } from './pages/admin/AdminDocumentsPage';
import { AdminVerificationPage } from './pages/admin/AdminVerificationPage';
import { AdminPayslipsPage } from './pages/admin/AdminPayslipsPage';
import { AdminNotificationsPage } from './pages/admin/AdminNotificationsPage';
import { AdminSupportPage } from './pages/admin/AdminSupportPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminAuditLogsPage } from './pages/admin/AdminAuditLogsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminApprovalsPage } from './pages/admin/AdminApprovalsPage';
import { AdminImportPage } from './pages/admin/AdminImportPage';

// Employee pages
import { EmployeeDashboardPage } from './pages/employee/EmployeeDashboardPage';
import { EmployeeProfilePage } from './pages/employee/EmployeeProfilePage';
import { EmployeeAttendancePage } from './pages/employee/EmployeeAttendancePage';
import { EmployeeLoginActivityPage } from './pages/employee/EmployeeLoginActivityPage';
import { EmployeeRotaPage } from './pages/employee/EmployeeRotaPage';
import { EmployeeTasksPage } from './pages/employee/EmployeeTasksPage';
import { EmployeeLeavePage } from './pages/employee/EmployeeLeavePage';
import { EmployeeDocumentsPage } from './pages/employee/EmployeeDocumentsPage';
import { EmployeePayslipsPage } from './pages/employee/EmployeePayslipsPage';
import { EmployeeNotificationsPage } from './pages/employee/EmployeeNotificationsPage';
import { EmployeeSupportPage } from './pages/employee/EmployeeSupportPage';

function ProtectedRoute({
  requireAdminPortal = false,
  children,
}: {
  requireAdminPortal?: boolean;
  children: React.ReactNode;
}) {
  const { user, loading, isAdminPortalUser } = useAuth();
  if (loading) return <LoadingSpinner label="Verifying session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (requireAdminPortal && !isAdminPortalUser) {
    return <Navigate to="/employee/dashboard" replace />;
  }
  return <>{children}</>;
}

function RootRedirect() {
  const { user, loading, isAdminPortalUser } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={isAdminPortalUser ? '/admin/dashboard' : '/employee/dashboard'} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/set-password" element={<SetPasswordPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/" element={<RootRedirect />} />

          {/* Admin Portal */}
          <Route path="/admin/dashboard" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminDashboardPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/employees" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminEmployeesPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/employees/:id" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminEmployeeDetailPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/approvals" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminApprovalsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/hiring" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminHiringPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/import" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminImportPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/attendance" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminAttendancePage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/login-activity" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminLoginActivityPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/calendar" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminCalendarPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/timesheets" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminTimesheetsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/leave" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminLeavePage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/tasks" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminTasksPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/documents" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminDocumentsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/payslips" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminPayslipsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/notifications" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminNotificationsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/support" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminSupportPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/reports" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminReportsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/verification" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminVerificationPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/audit-logs" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminAuditLogsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/admin/settings" element={<ProtectedRoute requireAdminPortal><AppLayout portal="admin"><AdminSettingsPage /></AppLayout></ProtectedRoute>} />

          {/* Employee Portal */}
          <Route path="/employee/dashboard" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeDashboardPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/profile" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeProfilePage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/attendance" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeAttendancePage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/login-activity" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeLoginActivityPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/rota" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeRotaPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/tasks" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeTasksPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/leave" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeLeavePage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/documents" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeDocumentsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/payslips" element={<ProtectedRoute><AppLayout portal="employee"><EmployeePayslipsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/notifications" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeNotificationsPage /></AppLayout></ProtectedRoute>} />
          <Route path="/employee/support" element={<ProtectedRoute><AppLayout portal="employee"><EmployeeSupportPage /></AppLayout></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
