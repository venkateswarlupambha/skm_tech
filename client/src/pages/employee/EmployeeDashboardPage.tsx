import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Square, Coffee, Megaphone, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatDateTime, formatTimeOnly } from '../../api/client';
import { AlertBanner, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';
import { ExpiryCard, ExpiryItem } from '../../components/ExpiryCard';
import { useAuth } from '../../context/AuthContext';
import { formatUkDate } from '../../api/client';

export function EmployeeDashboardPage() {
  const [data, setData] = useState<{
    timezone: string;
    today: string;
    hasEmployeeRecord: boolean;
    myExpiries?: ExpiryItem[];
    todayAttendance: Record<string, unknown> | null;
    openBreak: Record<string, unknown> | null;
    todayShift: Record<string, unknown> | null;
    upcomingShifts: Array<Record<string, unknown>>;
    pendingTasks: Array<Record<string, unknown>>;
    recentPayslips: Array<Record<string, unknown>>;
    pendingLeaveCount: number;
    announcements: Array<Record<string, unknown>>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const firstName = (user?.fullName || '').split(' ')[0];

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<NonNullable<typeof data>>('/api/dashboard/employee');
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

  const attAction = async (endpoint: string, label: string) => {
    setError(null);
    try {
      await apiFetch(`/api/attendance/${endpoint}`, { method: 'POST', body: JSON.stringify({}) });
      setSuccess(`${label} recorded with server timestamp.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    }
  };

  const markAnnRead = async (id: number) => {
    await apiFetch(`/api/comms/announcements/${id}/read`, { method: 'POST' });
    await load();
  };

  if (loading && !data) return <LoadingSpinner />;
  if (!data) return null;

  const isClockedIn = Boolean(data.todayAttendance?.clock_in_at && !data.todayAttendance?.clock_out_at);
  const onBreak = Boolean(data.openBreak);

  return (
    <div>
      <PageHeader
        title={firstName ? `Hello, ${firstName}` : 'My space'}
        subtitle={`${formatUkDate(data.today)} · Your attendance, rota, tasks and payslips in one place.`}
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <ExpiryCard items={data.myExpiries ?? []} variant="mine" />

      {/* Attendance Quick Bar */}
      {data.hasEmployeeRecord && (
        <div className="card p-5 mb-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Attendance Status</div>
            <div className="mt-1 flex items-center gap-2">
              <StatusBadge status={String(data.todayAttendance?.status || 'not_clocked_in')} label={data.todayAttendance ? undefined : 'Not Clocked In'} />
              {data.todayAttendance?.clock_in_at ? (
                <span className="text-xs text-slate-600">
                  In: {formatTimeOnly(String(data.todayAttendance.clock_in_at), data.timezone)}
                  {data.todayAttendance.clock_out_at ? ` • Out: ${formatTimeOnly(String(data.todayAttendance.clock_out_at), data.timezone)}` : ''}
                </span>
              ) : null}
            </div>
            {data.todayShift && (
              <div className="text-xs text-slate-500 mt-1">
                Scheduled today: <strong>{String(data.todayShift.shift_type_name)}</strong> ({String(data.todayShift.start_time)} - {String(data.todayShift.end_time)})
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {!isClockedIn && (
              <button
                type="button"
                onClick={() => attAction('clock-in', 'Clock In')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                <Play className="w-4 h-4" /> Clock In
              </button>
            )}
            {isClockedIn && !onBreak && (
              <button
                type="button"
                onClick={() => attAction('break-start', 'Break Started')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold"
              >
                <Coffee className="w-4 h-4" /> Start Break
              </button>
            )}
            {isClockedIn && onBreak && (
              <button
                type="button"
                onClick={() => attAction('break-end', 'Break Ended')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
              >
                <Coffee className="w-4 h-4" /> End Break
              </button>
            )}
            {isClockedIn && !onBreak && (
              <button
                type="button"
                onClick={() => attAction('clock-out', 'Clock Out')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold"
              >
                <Square className="w-4 h-4" /> Clock Out
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Announcements */}
        <div className="card p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-600" /> Company Announcements
          </h3>
          {data.announcements.length === 0 ? (
            <p className="text-xs text-slate-500">No announcements at this time.</p>
          ) : (
            <div className="space-y-3">
              {data.announcements.map((a) => (
                <div key={String(a.id)} className={`p-3 rounded-lg border text-xs ${Number(a.is_read) === 0 ? 'bg-blue-50/50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex justify-between items-start gap-2">
                    <strong className="text-slate-900">{String(a.title)}</strong>
                    {Number(a.is_read) === 0 && (
                      <button type="button" onClick={() => markAnnRead(Number(a.id))} className="text-blue-600 font-medium hover:underline shrink-0">
                        Mark read
                      </button>
                    )}
                  </div>
                  <p className="text-slate-600 mt-1">{String(a.content)}</p>
                  <div className="text-[11px] text-slate-400 mt-1">{formatDateTime(String(a.created_at), data.timezone)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Shifts */}
        <div className="card p-4 shadow-xs">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Shifts</h3>
            <button type="button" onClick={() => navigate('/my/rota')} className="text-xs text-blue-600 hover:underline">View Rota</button>
          </div>
          {data.upcomingShifts.length === 0 ? <p className="text-xs text-slate-500">No upcoming shifts.</p> : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.upcomingShifts.map((s) => (
                <div key={String(s.id)} className="py-2 flex justify-between">
                  <span className="font-medium text-slate-800">{String(s.shift_date)} • {String(s.shift_type_name)}</span>
                  <span className="font-mono text-slate-600">{String(s.start_time)} - {String(s.end_time)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pending Tasks */}
        <div className="card p-4 shadow-xs">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-sm font-semibold text-slate-900">My Pending Tasks</h3>
            <button type="button" onClick={() => navigate('/my/tasks')} className="text-xs text-blue-600 hover:underline">All Tasks</button>
          </div>
          {data.pendingTasks.length === 0 ? <p className="text-xs text-slate-500">All tasks completed.</p> : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.pendingTasks.map((t) => (
                <div key={String(t.id)} className="py-2 flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-medium text-slate-800">{String(t.title)}</span>
                  </div>
                  <StatusBadge status={String(t.status)} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Payslips */}
        <div className="card p-4 shadow-xs">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Payslips</h3>
            <button type="button" onClick={() => navigate('/my/payslips')} className="text-xs text-blue-600 hover:underline">All Payslips</button>
          </div>
          {data.recentPayslips.length === 0 ? <p className="text-xs text-slate-500">No payslips available yet.</p> : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.recentPayslips.map((p) => (
                <div key={String(p.id)} className="py-2 flex justify-between items-center">
                  <span className="font-medium text-slate-800">{String(p.title)}</span>
                  <a href={`/api/payslips/${p.id}/download`} className="text-blue-600 font-medium hover:underline">Download</a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
