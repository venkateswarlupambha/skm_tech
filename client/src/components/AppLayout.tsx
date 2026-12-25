import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, UserPlus, Clock, KeyRound, CalendarDays, FileSpreadsheet,
  CalendarOff, CheckSquare, FolderLock, Receipt, Bell, LifeBuoy, BarChart3, ShieldCheck,
  History, Settings, User, LogOut, Menu, X, Lock, Search, Inbox, FileUp, Building2,
  CreditCard, ChevronDown, CircleUserRound, BookOpen, PlayCircle, Headset, Moon, Sun, SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, companyInitials } from '../api/client';
import { AlertBanner, Modal } from './UI';
import { GuidedTour, START_TOUR_EVENT } from './GuidedTour';
import { TeamwareMark } from './TeamwareLogo';
import { FeatureKey } from '../config/features';
import { useTheme } from '../context/ThemeContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  feature?: FeatureKey;
}
interface NavSection { label: string; items: NavItem[] }

const PAGE_TITLES: Array<[RegExp, string]> = [
  [/^\/dashboard/, 'Dashboard'],
  [/^\/people\/\d+/, 'Employee record'],
  [/^\/people/, 'People'],
  [/^\/hiring/, 'Hiring'],
  [/^\/approvals/, 'Approvals'],
  [/^\/import/, 'Import history'],
  [/^\/attendance/, 'Attendance'],
  [/^\/calendar/, 'Calendar & rota'],
  [/^\/timesheets/, 'Timesheets'],
  [/^\/leave/, 'Leave & holidays'],
  [/^\/tasks/, 'Tasks'],
  [/^\/documents/, 'Documents'],
  [/^\/payslips/, 'Payslips'],
  [/^\/notifications/, 'Notifications'],
  [/^\/support/, 'Support'],
  [/^\/contact-support/, 'Contact support'],
  [/^\/platform\/support/, 'Support console'],
  [/^\/reports/, 'Reports'],
  [/^\/verification/, 'Verification'],
  [/^\/audit-logs/, 'Audit log'],
  [/^\/login-activity/, 'Login activity'],
  [/^\/settings/, 'Settings Centre'],
  [/^\/my\/settings/, 'My settings'],
  [/^\/billing/, 'Company & billing'],
  [/^\/help/, 'Help Centre'],
  [/^\/my\/security/, 'Account security'],
  [/^\/my\/?$/, 'My space'],
  [/^\/my\//, 'My space'],
];

/**
 * One app, one shell. What you see depends on your role — there is no
 * Admin/Employee portal switching. Managers and admins also get a
 * "My space" section for their own attendance, leave, payslips and documents.
 */
export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, publicSettings, unreadNotifications, logout, canManagePeople, isOwnerOrAdmin, refreshUser, featureEnabled } = useAuth();
  const { resolved, toggle: toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwModal, setPwModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: number; title: string; subtitle: string; url: string }>>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ isPlatformAdmin: boolean }>('/api/platform/me')
      .then((r) => { if (!cancelled) setIsPlatformAdmin(Boolean(r.isPlatformAdmin)); })
      .catch(() => { /* not a platform admin */ });
    return () => { cancelled = true; };
  }, [user?.userId]);
  const navigate = useNavigate();
  const location = useLocation();

  const companyName = user?.company?.name || publicSettings.companyName;
  const plan = user?.company?.plan;
  const pageTitle = PAGE_TITLES.find(([re]) => re.test(location.pathname))?.[1] || 'Home';

  const sections: NavSection[] = [];
  if (canManagePeople) {
    sections.push({
      label: 'Overview',
      items: [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/approvals', label: 'Approvals', icon: Inbox },
        { to: '/calendar', label: 'Calendar & rota', icon: CalendarDays, feature: 'rota' },
      ],
    });
    sections.push({
      label: 'People',
      items: [
        { to: '/people', label: 'Employees', icon: Users },
        { to: '/hiring', label: 'Hiring & onboarding', icon: UserPlus, feature: 'hiring' },
        ...(isOwnerOrAdmin ? [{ to: '/import', label: 'Import history data', icon: FileUp }] : []),
      ],
    });
    sections.push({
      label: 'Time & work',
      items: [
        { to: '/attendance', label: 'Attendance', icon: Clock, feature: 'attendance' },
        { to: '/timesheets', label: 'Timesheets', icon: FileSpreadsheet, feature: 'timesheets' },
        { to: '/leave', label: 'Leave & holidays', icon: CalendarOff, feature: 'leave' },
        { to: '/tasks', label: 'Tasks', icon: CheckSquare, feature: 'tasks' },
        { to: '/documents', label: 'Documents', icon: FolderLock, feature: 'documents' },
        { to: '/payslips', label: 'Payslips', icon: Receipt, feature: 'payslips' },
      ],
    });
  } else {
    sections.push({
      label: 'Overview',
      items: [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
      ],
    });
  }

  if (user?.employeeId) {
    sections.push({
      label: 'My space',
      items: [
        ...(canManagePeople ? [{ to: '/my', label: 'My overview', icon: CircleUserRound }] : []),
        { to: '/my/profile', label: 'My profile', icon: User },
        { to: '/my/security', label: 'Account security', icon: ShieldCheck },
        { to: '/my/settings', label: 'My settings', icon: SlidersHorizontal },
        { to: '/my/attendance', label: 'My attendance', icon: Clock, feature: 'attendance' },
        { to: '/my/rota', label: 'My rota', icon: CalendarDays, feature: 'rota' },
        { to: '/my/tasks', label: 'My tasks', icon: CheckSquare, feature: 'tasks' },
        { to: '/my/leave', label: 'My leave', icon: CalendarOff, feature: 'leave' },
        { to: '/my/documents', label: 'My documents', icon: FolderLock, feature: 'documents' },
        { to: '/my/payslips', label: 'My payslips', icon: Receipt, feature: 'payslips' },
        { to: '/my/support', label: 'Message company admin', icon: LifeBuoy, feature: 'support' },
      ],
    });
  }

  if (canManagePeople) {
    sections.push({
      label: 'Company',
      items: [
        { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
        { to: '/support', label: 'Support inbox', icon: LifeBuoy, feature: 'support' },
        { to: '/reports', label: 'Reports', icon: BarChart3, feature: 'reports' },
        { to: '/verification', label: 'Verification', icon: ShieldCheck },
        { to: '/login-activity', label: 'Login activity', icon: KeyRound },
        { to: '/audit-logs', label: 'Audit log', icon: History },
        ...(isOwnerOrAdmin
          ? [
              { to: '/settings', label: 'Settings Centre', icon: Settings },
              { to: '/billing', label: 'Company & billing', icon: CreditCard },
            ]
          : []),
      ],
    });
  }

  sections.push({
    label: 'Help',
    items: [
      { to: '/help', label: 'Help Centre & guides', icon: BookOpen, feature: 'help_centre' },
      { to: '/contact-support', label: isOwnerOrAdmin ? 'Contact Teamware support' : 'Message your company admin', icon: Headset, feature: 'support' },
      ...(isPlatformAdmin
        ? [{ to: '/platform/support', label: 'Support console (owner)', icon: LifeBuoy }]
        : []),
    ],
  });

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    navigate('/login');
  };

  useEffect(() => {
    const q = globalSearch.trim();
    if (q.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ results: typeof searchResults }>(`/api/search?q=${encodeURIComponent(q)}`);
        setSearchResults(res.results || []);
        setSearchOpen(true);
      } catch { setSearchResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [globalSearch]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setProfileOpen(false); setSearchOpen(false); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim();
    if (!q) return;
    if (searchResults[0]) {
      navigate(searchResults[0].url);
    } else {
      navigate(canManagePeople ? `/people?q=${encodeURIComponent(q)}` : `/my/tasks?q=${encodeURIComponent(q)}`);
    }
    setSearchOpen(false);
    setGlobalSearch('');
  };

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

  const initials = (user?.fullName || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0a1120] text-slate-200">
      <div className="px-4 pt-5 pb-4 flex items-center justify-between gap-2">
        <button type="button" onClick={() => { setMobileOpen(false); navigate('/dashboard'); }} className="flex items-center gap-3 min-w-0 text-left cursor-pointer">
          {publicSettings.hasLogo ? (
            <img src="/api/admin/logo" alt="" className="w-10 h-10 rounded-xl object-cover bg-white shrink-0" />
          ) : (
            <span className="w-10 h-10 rounded-xl bg-brand flex items-center justify-center font-bold text-white shrink-0" aria-hidden="true">
              {companyInitials(companyName)}
            </span>
          )}
          <span className="min-w-0">
            <span className="block text-[15px] font-bold text-white truncate leading-tight">{companyName}</span>
            <span className="block text-[11px] text-slate-400 truncate">
              {`Teamware workspace${plan ? ` · ${plan} plan` : ''}`}
            </span>
          </span>
        </button>
        <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="lg:hidden p-2 -m-1 text-slate-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
        {sections.map((section) => ({ ...section, items: section.items.filter((i) => !i.feature || featureEnabled(i.feature)) })).filter((section) => section.items.length > 0).map((section) => (
          <div key={section.label}>
            <div className="nav-section-label">{section.label}</div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    data-tour-nav={item.to}
                    end={item.to === '/my' || item.to === '/dashboard'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-3 py-2 rounded-[10px] text-sm font-medium transition ${
                        isActive ? 'bg-brand text-white shadow-[0_6px_16px_-6px_rgba(0,0,0,0.6)]' : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
                      }`
                    }
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-[18px] h-[18px] shrink-0 opacity-90" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-rose-500 text-white">{item.badge}</span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="px-4 py-3 border-t border-white/10 flex items-center gap-2" aria-label="Powered by Teamware">
        <TeamwareMark size={20} />
        <span className="text-[11px] text-slate-400">Powered by <span className="font-bold text-slate-200">Team<span className="text-indigo-300">ware</span></span></span>
      </div>
      <div className="p-3 border-t border-white/10">
        <div className="flex items-center gap-2.5 px-2 py-1">
          <span className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-white shrink-0" aria-hidden="true">{initials}</span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-white truncate leading-tight">{user?.fullName}</span>
            <span className="block text-[11px] text-slate-400 truncate">{user?.roleDisplayName}</span>
          </span>
        </div>
      </div>
    </div>
  );

  const mobileNav: NavItem[] = canManagePeople
    ? [
        { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
        { to: '/approvals', label: 'Approvals', icon: Inbox },
        { to: '/people', label: 'People', icon: Users },
        { to: '/my/attendance', label: 'Clock', icon: Clock, feature: 'attendance' },
        { to: '/notifications', label: 'Alerts', icon: Bell, badge: unreadNotifications },
      ]
    : [
        { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
        { to: '/my/attendance', label: 'Clock', icon: Clock, feature: 'attendance' },
        { to: '/my/rota', label: 'Rota', icon: CalendarDays, feature: 'rota' },
        { to: '/my/tasks', label: 'Tasks', icon: CheckSquare, feature: 'tasks' },
        { to: '/notifications', label: 'Alerts', icon: Bell, badge: unreadNotifications },
      ];

  return (
    <div className="min-h-screen flex bg-[#f6f7f9]">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:bg-white focus:px-4 focus:py-2 focus:rounded-lg focus:shadow-lg text-sm font-medium">
        Skip to main content
      </a>
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-label="Menu">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">
            <SidebarContent />
          </div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-slate-900/50 cursor-default" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/85 backdrop-blur border-b border-slate-200/80 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" onClick={() => setMobileOpen(true)} className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Open menu">
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-slate-900 truncate leading-tight">{pageTitle}</div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 truncate">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{companyName}</span>
                <span aria-hidden="true">·</span>
                <span>{publicSettings.timezone}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <form onSubmit={handleGlobalSearch} data-tour="search" className="hidden md:flex items-center relative" role="search">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                aria-label="Search people, documents and tasks"
                placeholder="Search people, documents, tasks…"
                className="w-60 xl:w-80 pl-9 pr-3 py-2 bg-slate-100/80 border border-transparent rounded-xl text-sm focus:bg-white"
              />
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute top-full mt-2 left-0 right-0 bg-white border border-slate-200 rounded-2xl shadow-[0_16px_40px_-12px_rgba(16,24,40,0.3)] z-50 overflow-hidden py-1">
                  {searchResults.map((r) => (
                    <button
                      key={`${r.type}-${r.id}-${r.url}`}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { navigate(r.url); setSearchOpen(false); setGlobalSearch(''); }}
                      className="w-full text-left px-4 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="block text-sm font-semibold text-slate-900 truncate">{r.title}</span>
                      <span className="block text-xs text-slate-500 truncate capitalize">{r.type} · {r.subtitle}</span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            <button
              type="button"
              onClick={toggleTheme}
              className="relative p-2.5 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={resolved === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {resolved === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {featureEnabled('help_centre') && (
            <button
              type="button"
              onClick={() => navigate('/help')}
              className="relative p-2.5 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Help Centre"
              title="Help Centre & guides"
            >
              <BookOpen className="w-5 h-5" />
            </button>
            )}

            <button
              type="button"
              data-tour="notifications"
              onClick={() => navigate('/notifications')}
              className="relative p-2.5 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1 right-1 min-w-4 h-4 px-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-brand text-white flex items-center justify-center text-xs font-bold" aria-hidden="true">{initials}</span>
                <span className="hidden sm:block text-left">
                  <span className="block text-[13px] font-semibold text-slate-900 leading-tight max-w-[140px] truncate">{user?.fullName}</span>
                  <span className="block text-[11px] text-slate-500 leading-tight">{user?.roleDisplayName}</span>
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400" />
              </button>
              {profileOpen && (
                <div role="menu" className="absolute right-0 top-full mt-2 w-60 bg-white border border-slate-200 rounded-2xl shadow-[0_16px_40px_-12px_rgba(16,24,40,0.3)] z-50 py-2 overflow-hidden">
                  <div className="px-4 py-2 border-b border-slate-100">
                    <div className="text-sm font-semibold text-slate-900 truncate">{user?.fullName}</div>
                    <div className="text-xs text-slate-500 truncate">{user?.email}</div>
                  </div>
                  {user?.employeeId && (
                    <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); navigate('/my/profile'); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <User className="w-4 h-4 text-slate-400" /> My profile
                    </button>
                  )}
                  {isOwnerOrAdmin && (
                    <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); navigate('/billing'); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <CreditCard className="w-4 h-4 text-slate-400" /> Company & billing
                    </button>
                  )}
                  <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); navigate('/my/settings'); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <SlidersHorizontal className="w-4 h-4 text-slate-400" /> My settings
                  </button>
                  {featureEnabled('help_centre') && (
                  <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); navigate('/help'); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <BookOpen className="w-4 h-4 text-slate-400" /> Help Centre & guides
                  </button>
                  )}
                  {featureEnabled('guided_tour') && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setProfileOpen(false); window.dispatchEvent(new Event(START_TOUR_EVENT)); }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <PlayCircle className="w-4 h-4 text-slate-400" /> Take the tour
                  </button>
                  )}
                  <button type="button" role="menuitem" onClick={() => { setProfileOpen(false); setPwModal(true); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <Lock className="w-4 h-4 text-slate-400" /> Change password
                  </button>
                  <button type="button" role="menuitem" onClick={handleLogout} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-rose-700 hover:bg-rose-50 cursor-pointer">
                    <LogOut className="w-4 h-4" /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {user?.twoFactorSetupRequired && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex items-center justify-between text-[13px] text-amber-900">
            <span>Your company requires two-factor authentication for owners and admins.</span>
            <button type="button" onClick={() => navigate('/my/security')} className="font-semibold underline ml-3 shrink-0 cursor-pointer">
              Set it up now
            </button>
          </div>
        )}

        {user?.mustChangePassword && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex items-center justify-between text-[13px] text-amber-900">
            <span>Please set your own password to keep your account secure.</span>
            <button type="button" onClick={() => setPwModal(true)} className="font-semibold underline ml-3 shrink-0 cursor-pointer">
              Change password
            </button>
          </div>
        )}

        <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1400px] w-full mx-auto">
          {children}
        </main>

        <nav aria-label="Quick" className="lg:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 flex justify-around py-1.5 z-30 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
          {mobileNav.filter((i) => !i.feature || featureEnabled(i.feature)).map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center px-3 py-1.5 text-[11px] font-semibold rounded-xl cursor-pointer ${active ? 'text-brand' : 'text-slate-500'}`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-0.5 right-2 min-w-4 h-4 px-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <GuidedTour />

      <Modal open={pwModal} onClose={() => setPwModal(false)} title="Change password">
        <AlertBanner type="error" message={pwError} onDismiss={() => setPwError(null)} />
        <AlertBanner type="success" message={pwSuccess} />
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label htmlFor="current-password" className="label">Current password</label>
            <input id="current-password" type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="input" />
          </div>
          <div>
            <label htmlFor="new-password" className="label">New password (at least 8 characters)</label>
            <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="input" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setPwModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Update password</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
