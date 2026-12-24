import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  Clock,
  KeyRound,
  CalendarDays,
  FileSpreadsheet,
  CalendarOff,
  CheckSquare,
  FolderLock,
  Receipt,
  Bell,
  LifeBuoy,
  BarChart3,
  ShieldCheck,
  History,
  Settings,
  User,
  LogOut,
  Menu,
  X,
  Lock,
  ArrowLeftRight,
  Search,
  Inbox,
  FileUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, companyInitials } from '../api/client';
import { AlertBanner, Modal } from './UI';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function AppLayout({
  portal,
  children,
}: {
  portal: 'admin' | 'employee';
  children: React.ReactNode;
}) {
  const { user, publicSettings, unreadNotifications, logout, isAdminPortalUser, refreshUser } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwModal, setPwModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: number; title: string; subtitle: string; url: string }>>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const adminNav: NavItem[] = [
    { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/admin/employees', label: 'Employees', icon: Users },
    { to: '/admin/hiring', label: 'Hiring & Onboarding', icon: UserPlus },
    { to: '/admin/approvals', label: 'Approvals Centre', icon: Inbox },
    ...(user?.roleName === 'admin' ? [{ to: '/admin/import', label: 'Import History Data', icon: FileUp }] : []),
    { to: '/admin/attendance', label: 'Attendance', icon: Clock },
    { to: '/admin/login-activity', label: 'Login Activity', icon: KeyRound },
    { to: '/admin/calendar', label: 'Calendar & Rota', icon: CalendarDays },
    { to: '/admin/timesheets', label: 'Timesheets', icon: FileSpreadsheet },
    { to: '/admin/leave', label: 'Leave & Holidays', icon: CalendarOff },
    { to: '/admin/tasks', label: 'Tasks', icon: CheckSquare },
    { to: '/admin/documents', label: 'Documents', icon: FolderLock },
    { to: '/admin/payslips', label: 'Payslips', icon: Receipt },
    { to: '/admin/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/admin/support', label: 'Support', icon: LifeBuoy },
    { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { to: '/admin/verification', label: 'Verification', icon: ShieldCheck },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: History },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
  ];

  const employeeNav: NavItem[] = [
    { to: '/employee/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/employee/profile', label: 'My Profile', icon: User },
    { to: '/employee/attendance', label: 'My Attendance', icon: Clock },
    { to: '/employee/login-activity', label: 'My Login Activity', icon: KeyRound },
    { to: '/employee/rota', label: 'My Rota', icon: CalendarDays },
    { to: '/employee/tasks', label: 'My Tasks', icon: CheckSquare },
    { to: '/employee/leave', label: 'My Leave', icon: CalendarOff },
    { to: '/employee/documents', label: 'My Documents', icon: FolderLock },
    { to: '/employee/payslips', label: 'My Payslips', icon: Receipt },
    { to: '/employee/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/employee/support', label: 'Support', icon: LifeBuoy },
  ];

  const navItems = portal === 'admin' ? adminNav : employeeNav;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim();
    if (!q) return;
    if (searchResults[0]) {
      navigate(searchResults[0].url);
      setSearchOpen(false);
      setGlobalSearch('');
      return;
    }
    const base = portal === 'admin' ? '/admin/employees' : '/employee/tasks';
    navigate(`${base}?q=${encodeURIComponent(q)}`);
    setSearchOpen(false);
  };

  React.useEffect(() => {
    const q = globalSearch.trim();
    if (q.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ results: Array<{ type: string; id: number; title: string; subtitle: string; url: string }> }>(`/api/search?q=${encodeURIComponent(q)}`);
        setSearchResults(res.results || []);
        setSearchOpen(true);
      } catch { setSearchResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [globalSearch]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setPwSuccess('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      await refreshUser();
      setTimeout(() => setPwModal(false), 1200);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to change password');
    }
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          {publicSettings.hasLogo ? (
            <img src="/api/admin/logo" alt="Logo" className="w-8 h-8 rounded-lg object-cover bg-white" />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center font-bold text-sm text-white shrink-0" aria-hidden="true">
              {companyInitials(publicSettings.companyName)}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">{publicSettings.companyName}</div>
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">
              {portal === 'admin' ? 'Admin Portal' : 'Employee Portal'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="lg:hidden p-2 -m-1 text-slate-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label={portal === 'admin' ? 'Admin' : 'Employee'} className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="ml-2 px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-rose-500 text-white">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-800 space-y-2">
        {isAdminPortalUser && user?.employeeId && (
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              navigate(portal === 'admin' ? '/employee/dashboard' : '/admin/dashboard');
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            {portal === 'admin' ? 'Switch to Employee Portal' : 'Switch to Admin Portal'}
          </button>
        )}
        <div className="px-2 py-1 text-xs text-slate-400 truncate">
          Signed in as <span className="text-slate-200 font-medium">{user?.fullName}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:bg-white focus:px-4 focus:py-2 focus:rounded-lg focus:shadow-lg text-sm font-medium">
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">
            <SidebarContent />
          </div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-slate-900/50 cursor-default" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                {publicSettings.timezone}
              </span>
              <span className="capitalize">{user?.roleDisplayName}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <form onSubmit={handleGlobalSearch} className="hidden md:flex items-center relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5" />
              <input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                aria-label="Search employees, documents and tasks"
                placeholder="Search employees, docs, tasks..."
                className="w-56 lg:w-72 pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                  {searchResults.map((r) => (
                    <button
                      key={`${r.type}-${r.id}-${r.url}`}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { navigate(r.url); setSearchOpen(false); setGlobalSearch(''); }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 border-b last:border-b-0 border-slate-100 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 truncate">{r.title}</div>
                      <div className="text-[11px] text-slate-500 truncate">{r.type} • {r.subtitle}</div>
                    </button>
                  ))}
                </div>
              )}
            </form>
            <button
              type="button"
              onClick={() => navigate(portal === 'admin' ? '/admin/notifications' : '/employee/notifications')}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPwModal(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Password
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        {user?.mustChangePassword && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex items-center justify-between text-xs text-amber-800">
            <span>Your account uses an administrator-assigned initial password. Please update your password.</span>
            <button
              type="button"
              onClick={() => setPwModal(true)}
              className="font-semibold underline ml-3 shrink-0"
            >
              Change Password
            </button>
          </div>
        )}

        <main id="main-content" className="flex-1 p-4 sm:p-6 pb-20 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Mobile quick bottom navigation for Employee portal */}
        {portal === 'employee' && (
          <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 flex justify-around py-1.5 z-30">
            {[
              { to: '/employee/dashboard', label: 'Home', icon: LayoutDashboard },
              { to: '/employee/attendance', label: 'Clock', icon: Clock },
              { to: '/employee/rota', label: 'Rota', icon: CalendarDays },
              { to: '/employee/tasks', label: 'Tasks', icon: CheckSquare },
              { to: '/employee/notifications', label: 'Alerts', icon: Bell },
            ].map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => navigate(item.to)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col items-center px-3 py-1.5 text-[11px] font-medium rounded-lg ${
                    active ? 'text-brand' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <Modal open={pwModal} onClose={() => setPwModal(false)} title="Change Password">
        <AlertBanner type="error" message={pwError} onDismiss={() => setPwError(null)} />
        <AlertBanner type="success" message={pwSuccess} />
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPwModal(false)}
              className="px-4 py-2 rounded-lg text-sm border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700"
            >
              Update Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
