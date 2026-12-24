import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserPlus,
  Upload,
  Receipt,
  CalendarPlus,
  FileSpreadsheet,
  ClipboardPlus,
  CheckCircle,
  ShieldCheck,
  KeyRound,
  BarChart3,
  RefreshCw,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
import { LoadingSpinner, PageHeader, StatCard, StatusBadge, AlertBanner } from '../../components/UI';
import { ExpiryCard, ExpiryItem } from '../../components/ExpiryCard';
import { useAuth } from '../../context/AuthContext';

interface DashboardData {
  serverTime: string;
  timezone: string;
  today: string;
  metrics: {
    totalEmployees: number;
    activeEmployees: number;
    inactiveEmployees: number;
    newHires: number;
    clockedIn: number;
    clockedOut: number;
    scheduledToday: number;
    absentToday: number;
    lateArrivals: number;
    earlyDepartures: number;
    missingClockIns: number;
    missingClockOuts: number;
    onLeave: number;
    pendingLeaveRequests: number;
    pendingDocVerification: number;
    pendingSupportMessages: number;
    pendingTasks: number;
    overdueTasks: number;
    failedLoginAttempts24h: number;
  };
  lists: {
    expiries?: ExpiryItem[];
    upcomingShifts: Array<Record<string, string | number>>;
    upcomingHolidays: Array<Record<string, string | number>>;
    recentLoginActivity: Array<Record<string, string | number | null>>;
    recentEmployeeChanges: Array<Record<string, string | number>>;
    recentAttendanceChanges: Array<Record<string, string | number>>;
    recentDocumentUploads: Array<Record<string, string | number | null>>;
    recentPayslipUploads: Array<Record<string, string | number>>;
    recentAdminActivity: Array<Record<string, string | number>>;
  };
}

export function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const firstName = (user?.fullName || '').split(' ')[0];

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard/admin');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) return <LoadingSpinner label="Loading your dashboard…" />;
  if (error && !data) return <AlertBanner type="error" message={error} />;
  if (!data) return null;

  const { metrics, lists, timezone, today } = data;

  const attendancePie = [
    { name: 'Clocked In', value: metrics.clockedIn, color: '#059669' },
    { name: 'Clocked Out', value: metrics.clockedOut, color: '#64748b' },
    { name: 'Absent', value: metrics.absentToday, color: '#e11d48' },
    { name: 'On Leave', value: metrics.onLeave, color: '#2563eb' },
  ].filter((d) => d.value > 0);
  const opsBar = [
    { name: 'Late', value: metrics.lateArrivals, fill: '#d97706' },
    { name: 'Early', value: metrics.earlyDepartures, fill: '#f59e0b' },
    { name: 'Miss In', value: metrics.missingClockIns, fill: '#fb7185' },
    { name: 'Miss Out', value: metrics.missingClockOuts, fill: '#ef4444' },
    { name: 'Pending Leave', value: metrics.pendingLeaveRequests, fill: '#3b82f6' },
    { name: 'Overdue Tasks', value: metrics.overdueTasks, fill: '#7c3aed' },
  ];

  const quickActionGroups = [
    {
      title: 'People',
      description: 'Employee setup',
      items: [
        { label: 'Add Employee', hint: 'Create a new employee profile', icon: UserPlus, to: '/people?action=add' },
        { label: 'Hire Employee', hint: 'Start hiring workflow', icon: UserPlus, to: '/hiring' },
      ],
    },
    {
      title: 'Schedule & Time',
      description: 'Rota and timesheets',
      items: [
        { label: 'Create Shift', hint: 'Add or manage shifts', icon: CalendarPlus, to: '/calendar' },
        { label: 'Import Timesheet', hint: 'Upload timesheet data', icon: FileSpreadsheet, to: '/timesheets' },
      ],
    },
    {
      title: 'Approvals',
      description: 'Review pending items',
      items: [
        { label: 'Approvals', hint: 'Leave, documents, rota & more', icon: CheckCircle, to: '/approvals' },
        { label: 'Review Documents', hint: 'Verify employee documents', icon: ShieldCheck, to: '/verification' },
      ],
    },
    {
      title: 'Files & Reports',
      description: 'Documents, pay, and insights',
      items: [
        { label: 'Upload Document', hint: 'Store an employee document', icon: Upload, to: '/documents' },
        { label: 'Upload Payslip', hint: 'Publish a payslip', icon: Receipt, to: '/payslips' },
        { label: 'Assign Task', hint: 'Create or assign work', icon: ClipboardPlus, to: '/tasks' },
        { label: 'Generate Report', hint: 'View and export reports', icon: BarChart3, to: '/reports' },
        { label: 'Login Activity', hint: 'Check sign-in history', icon: KeyRound, to: '/login-activity' },
      ],
    },
  ];

  return (
    <div>
      <PageHeader
        title={firstName ? `Good day, ${firstName}` : 'Dashboard'}
        subtitle={`${formatUkDate(today)} · ${timezone} · Here's what's happening across your company today.`}
        actions={
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-white border border-slate-200 hover:bg-slate-50 text-slate-700"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {metrics.totalEmployees <= 1 && (
        <section className="card p-5 sm:p-6 mb-6 border-brand bg-brand-soft/40" aria-label="Getting started">
          <h2 className="font-bold text-[17px] text-slate-900">Welcome — let's set up your company</h2>
          <p className="text-sm text-slate-600 mt-1">Three quick steps and your team can start using the workspace.</p>
          <ol className="mt-4 grid sm:grid-cols-3 gap-3 text-sm">
            <li>
              <button type="button" onClick={() => navigate('/people?action=add')} className="w-full text-left card p-4 hover:shadow-md transition cursor-pointer">
                <span className="font-bold text-brand">1. Add your team</span>
                <span className="block text-slate-600 mt-1">Add employees one by one, or import past years from a spreadsheet.</span>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/settings')} className="w-full text-left card p-4 hover:shadow-md transition cursor-pointer">
                <span className="font-bold text-brand">2. Make it yours</span>
                <span className="block text-slate-600 mt-1">Add your logo and brand colour in Settings.</span>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/people')} className="w-full text-left card p-4 hover:shadow-md transition cursor-pointer">
                <span className="font-bold text-brand">3. Invite everyone</span>
                <span className="block text-slate-600 mt-1">Open an employee record and email their secure invite link.</span>
              </button>
            </li>
          </ol>
        </section>
      )}

      <ExpiryCard items={lists.expiries ?? []} variant="admin" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <div className="card p-4">
          <div className="text-xs text-slate-500">Needs Attention</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{metrics.pendingLeaveRequests + metrics.pendingDocVerification + metrics.pendingSupportMessages + metrics.overdueTasks}</div>
          <div className="text-xs text-slate-500 mt-1">Leave, docs, support, overdue tasks</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Attendance Today</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{metrics.clockedIn} in / {metrics.absentToday} absent</div>
          <div className="text-xs text-slate-500 mt-1">Scheduled: {metrics.scheduledToday} • On leave: {metrics.onLeave}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Workforce</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{metrics.activeEmployees} active</div>
          <div className="text-xs text-slate-500 mt-1">Total: {metrics.totalEmployees} • New hires (30d): {metrics.newHires}</div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="card p-4 mb-6 shadow-xs">
        <div className="mb-4">
          <h2 className="text-[15px] font-bold text-slate-900">Quick actions</h2>
          <p className="text-xs text-slate-500">The things you do most, one click away.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {quickActionGroups.map((group) => (
            <div key={group.title} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="mb-2">
                <div className="text-xs font-semibold text-slate-800">{group.title}</div>
                <div className="text-[11px] text-slate-500">{group.description}</div>
              </div>
              <div className="space-y-2">
                {group.items.map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <button
                      key={qa.label}
                      type="button"
                      onClick={() => navigate(qa.to)}
                      className="w-full flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 text-left transition"
                    >
                      <span className="mt-0.5 p-1.5 rounded-md bg-blue-50 text-blue-600"><Icon className="w-3.5 h-3.5" /></span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-slate-800">{qa.label}</span>
                        <span className="block text-[11px] text-slate-500 leading-snug">{qa.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Visual Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <div className="card p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">Who’s In Today</h3>
          <p className="text-xs text-slate-500 mb-3">Simple view of attendance status for today</p>
          <div className="h-64">
            {attendancePie.length === 0 ? <div className="h-full flex items-center justify-center text-sm text-slate-500">No attendance data yet.</div> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={attendancePie} dataKey="value" nameKey="name" innerRadius={58} outerRadius={90} paddingAngle={2} label>
                    {attendancePie.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className="card p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">What Needs Attention</h3>
          <p className="text-xs text-slate-500 mb-3">Higher bars mean more items to review</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={opsBar} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {opsBar.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="mb-6 card shadow-xs p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Detailed Metrics</h2>
            <p className="text-xs text-slate-500">All key numbers, grouped by area</p>
          </div>
          <button type="button" onClick={() => navigate('/reports')} className="text-xs text-blue-600 font-medium hover:underline">Open Reports</button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[
            {
              title: 'People',
              items: [
                { label: 'Total Employees', value: metrics.totalEmployees, tone: metrics.totalEmployees > 0 ? 'text-slate-900' : 'text-slate-500', to: '/people' },
                { label: 'Active', value: metrics.activeEmployees, tone: 'text-emerald-700', to: '/people' },
                { label: 'Inactive / Archived', value: metrics.inactiveEmployees, tone: 'text-slate-600' },
                { label: 'New Hires (30d)', value: metrics.newHires, tone: 'text-blue-700', to: '/hiring' },
              ],
            },
            {
              title: 'Attendance',
              items: [
                { label: 'Scheduled Today', value: metrics.scheduledToday, tone: 'text-indigo-700', to: '/calendar' },
                { label: 'Clocked In Now', value: metrics.clockedIn, tone: 'text-emerald-700', to: '/attendance' },
                { label: 'Clocked Out Today', value: metrics.clockedOut, tone: 'text-slate-700', to: '/attendance' },
                { label: 'Absent', value: metrics.absentToday, tone: metrics.absentToday > 0 ? 'text-rose-700' : 'text-slate-600' },
                { label: 'Late Arrivals', value: metrics.lateArrivals, tone: metrics.lateArrivals > 0 ? 'text-amber-700' : 'text-slate-600' },
                { label: 'Missing Clock-Outs', value: metrics.missingClockOuts, tone: metrics.missingClockOuts > 0 ? 'text-rose-700' : 'text-slate-600' },
              ],
            },
            {
              title: 'Approvals & Risk',
              items: [
                { label: 'Pending Leave', value: metrics.pendingLeaveRequests, tone: metrics.pendingLeaveRequests > 0 ? 'text-amber-700' : 'text-slate-600', to: '/leave' },
                { label: 'Pending Verification', value: metrics.pendingDocVerification, tone: metrics.pendingDocVerification > 0 ? 'text-amber-700' : 'text-slate-600', to: '/verification' },
                { label: 'Open Support', value: metrics.pendingSupportMessages, tone: metrics.pendingSupportMessages > 0 ? 'text-blue-700' : 'text-slate-600', to: '/support' },
                { label: 'Overdue Tasks', value: metrics.overdueTasks, tone: metrics.overdueTasks > 0 ? 'text-rose-700' : 'text-slate-600', to: '/tasks' },
                { label: 'Failed Logins (24h)', value: metrics.failedLoginAttempts24h, tone: metrics.failedLoginAttempts24h > 0 ? 'text-rose-700' : 'text-slate-600', to: '/login-activity' },
              ],
            },
          ].map((group) => (
            <div key={group.title} className="rounded-xl border border-slate-200 bg-slate-50/40 p-3">
              <div className="text-xs font-semibold text-slate-700 mb-2">{group.title}</div>
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const Row: any = item.to ? 'button' : 'div';
                  return (
                    <Row
                      key={item.label}
                      type={item.to ? 'button' : undefined}
                      onClick={item.to ? () => navigate(item.to) : undefined}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs ${item.to ? 'hover:bg-white cursor-pointer' : ''}`}
                    >
                      <span className="text-slate-600">{item.label}</span>
                      <span className={`font-semibold ${item.tone}`}>{item.value}</span>
                    </Row>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Operational Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming Shifts */}
        <div className="card p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Shifts (7 Days)</h3>
            <button type="button" onClick={() => navigate('/calendar')} className="text-xs text-blue-600 font-medium hover:underline">
              Open Calendar
            </button>
          </div>
          {lists.upcomingShifts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No upcoming shifts scheduled.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {lists.upcomingShifts.map((s) => (
                <div key={String(s.id)} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{String(s.employee_name)}</div>
                    <div className="text-slate-500">{String(s.shift_type_name)} • {String(s.department_name || 'No Dept')}</div>
                  </div>
                  <div className="text-right font-mono text-slate-700">
                    <div>{String(s.shift_date)}</div>
                    <div className="text-slate-500">{String(s.start_time)} - {String(s.end_time)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Login Activity */}
        <div className="card p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Login Activity</h3>
            <button type="button" onClick={() => navigate('/login-activity')} className="text-xs text-blue-600 font-medium hover:underline">
              View All
            </button>
          </div>
          {lists.recentLoginActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No login events recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {lists.recentLoginActivity.map((l) => (
                <div key={String(l.id)} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">
                      {String(l.employee_name || l.identifier_attempted)}
                    </div>
                    <div className="text-slate-500 truncate">{String(l.device_info || '')}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusBadge status={String(l.event_type)} />
                    <div className="text-[11px] text-slate-400 mt-0.5">{formatDateTime(String(l.created_at), timezone)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Documents & Payslips */}
        <div className="card p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Documents & Payslips</h3>
            <button type="button" onClick={() => navigate('/documents')} className="text-xs text-blue-600 font-medium hover:underline">
              Manage Files
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <div className="font-medium text-slate-500 mb-1">Documents</div>
              {lists.recentDocumentUploads.length === 0 ? (
                <p className="text-slate-400">No documents uploaded.</p>
              ) : (
                lists.recentDocumentUploads.map((d) => (
                  <div key={`doc-${d.id}`} className="py-1.5 flex items-center justify-between border-b border-slate-100">
                    <span className="truncate font-medium text-slate-800">{String(d.title)}</span>
                    <StatusBadge status={String(d.verification_status)} />
                  </div>
                ))
              )}
            </div>
            <div>
              <div className="font-medium text-slate-500 mb-1">Payslips</div>
              {lists.recentPayslipUploads.length === 0 ? (
                <p className="text-slate-400">No payslips uploaded.</p>
              ) : (
                lists.recentPayslipUploads.map((p) => (
                  <div key={`pay-${p.id}`} className="py-1.5 flex items-center justify-between border-b border-slate-100">
                    <span className="truncate font-medium text-slate-800">{String(p.employee_name)} — {String(p.pay_month)}/{String(p.pay_year)}</span>
                    <StatusBadge status={String(p.delivery_status)} />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Recent Employee, Attendance & Administrative Activity */}
        <div className="card p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Administrative & Account Activity</h3>
            <button type="button" onClick={() => navigate('/audit-logs')} className="text-xs text-blue-600 font-medium hover:underline">
              Audit Logs
            </button>
          </div>
          {lists.recentAdminActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No administrative activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {lists.recentAdminActivity.slice(0, 8).map((a) => (
                <div key={String(a.id)} className="py-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900">{String(a.action)} • <span className="text-slate-600">{String(a.actor_name)}</span></div>
                    <div className="text-slate-500 truncate">{String(a.details)}</div>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(String(a.created_at), timezone)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
