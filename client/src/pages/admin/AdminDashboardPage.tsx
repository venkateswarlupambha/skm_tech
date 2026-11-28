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
import { apiFetch, formatDateTime } from '../../api/client';
import { LoadingSpinner, PageHeader, StatCard, StatusBadge, AlertBanner } from '../../components/UI';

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

  if (loading && !data) return <LoadingSpinner label="Loading operational dashboard..." />;
  if (error && !data) return <AlertBanner type="error" message={error} />;
  if (!data) return null;

  const { metrics, lists, timezone, today } = data;

  const quickActions = [
    { label: 'Add Employee', icon: UserPlus, to: '/admin/employees?action=add' },
    { label: 'Hire Employee', icon: UserPlus, to: '/admin/hiring' },
    { label: 'Upload Document', icon: Upload, to: '/admin/documents' },
    { label: 'Upload Payslip', icon: Receipt, to: '/admin/payslips' },
    { label: 'Create Shift', icon: CalendarPlus, to: '/admin/calendar' },
    { label: 'Import Timesheet', icon: FileSpreadsheet, to: '/admin/timesheets' },
    { label: 'Assign Task', icon: ClipboardPlus, to: '/admin/tasks' },
    { label: 'Approve Leave', icon: CheckCircle, to: '/admin/leave' },
    { label: 'Review Documents', icon: ShieldCheck, to: '/admin/verification' },
    { label: 'View Login Activity', icon: KeyRound, to: '/admin/login-activity' },
    { label: 'Generate Report', icon: BarChart3, to: '/admin/reports' },
  ];

  return (
    <div>
      <PageHeader
        title="Operational Dashboard"
        subtitle={`Real-time company overview for ${today} (${timezone})`}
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

      {/* Quick Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 shadow-xs">
        <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.label}
                type="button"
                onClick={() => navigate(qa.to)}
                className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 text-slate-700 text-xs font-medium transition text-left"
              >
                <Icon className="w-4 h-4 shrink-0 text-blue-600" />
                <span className="truncate">{qa.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Workforce & Attendance Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
        <StatCard label="Total Employees" value={metrics.totalEmployees} onClick={() => navigate('/admin/employees')} />
        <StatCard label="Active Employees" value={metrics.activeEmployees} tone="emerald" onClick={() => navigate('/admin/employees')} />
        <StatCard label="Inactive / Archived" value={metrics.inactiveEmployees} tone="slate" />
        <StatCard label="New Hires (30d)" value={metrics.newHires} tone="blue" onClick={() => navigate('/admin/hiring')} />
        <StatCard label="Scheduled Today" value={metrics.scheduledToday} tone="indigo" onClick={() => navigate('/admin/calendar')} />

        <StatCard label="Clocked In Now" value={metrics.clockedIn} tone="emerald" onClick={() => navigate('/admin/attendance')} />
        <StatCard label="Clocked Out Today" value={metrics.clockedOut} tone="slate" onClick={() => navigate('/admin/attendance')} />
        <StatCard label="Absent (Rule-Based)" value={metrics.absentToday} tone={metrics.absentToday > 0 ? 'rose' : 'slate'} />
        <StatCard label="Late Arrivals" value={metrics.lateArrivals} tone={metrics.lateArrivals > 0 ? 'amber' : 'slate'} />
        <StatCard label="Early Departures" value={metrics.earlyDepartures} tone={metrics.earlyDepartures > 0 ? 'amber' : 'slate'} />

        <StatCard label="Missing Clock-Ins" value={metrics.missingClockIns} tone={metrics.missingClockIns > 0 ? 'amber' : 'slate'} />
        <StatCard label="Missing Clock-Outs" value={metrics.missingClockOuts} tone={metrics.missingClockOuts > 0 ? 'rose' : 'slate'} />
        <StatCard label="Employees On Leave" value={metrics.onLeave} tone="blue" onClick={() => navigate('/admin/leave')} />
        <StatCard label="Pending Leave" value={metrics.pendingLeaveRequests} tone={metrics.pendingLeaveRequests > 0 ? 'amber' : 'slate'} onClick={() => navigate('/admin/leave')} />
        <StatCard label="Pending Verification" value={metrics.pendingDocVerification} tone={metrics.pendingDocVerification > 0 ? 'amber' : 'slate'} onClick={() => navigate('/admin/verification')} />

        <StatCard label="Open Support Tickets" value={metrics.pendingSupportMessages} tone={metrics.pendingSupportMessages > 0 ? 'blue' : 'slate'} onClick={() => navigate('/admin/support')} />
        <StatCard label="Pending Tasks" value={metrics.pendingTasks} tone="indigo" onClick={() => navigate('/admin/tasks')} />
        <StatCard label="Overdue Tasks" value={metrics.overdueTasks} tone={metrics.overdueTasks > 0 ? 'rose' : 'slate'} onClick={() => navigate('/admin/tasks')} />
        <StatCard label="Failed Logins (24h)" value={metrics.failedLoginAttempts24h} tone={metrics.failedLoginAttempts24h > 0 ? 'rose' : 'slate'} onClick={() => navigate('/admin/login-activity')} />
        <StatCard label="Upcoming Holidays" value={lists.upcomingHolidays.length} tone="emerald" onClick={() => navigate('/admin/leave')} />
      </div>

      {/* Operational Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming Shifts */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Shifts (7 Days)</h3>
            <button type="button" onClick={() => navigate('/admin/calendar')} className="text-xs text-blue-600 font-medium hover:underline">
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
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Login Activity</h3>
            <button type="button" onClick={() => navigate('/admin/login-activity')} className="text-xs text-blue-600 font-medium hover:underline">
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
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Documents & Payslips</h3>
            <button type="button" onClick={() => navigate('/admin/documents')} className="text-xs text-blue-600 font-medium hover:underline">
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
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Administrative & Account Activity</h3>
            <button type="button" onClick={() => navigate('/admin/audit-logs')} className="text-xs text-blue-600 font-medium hover:underline">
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
