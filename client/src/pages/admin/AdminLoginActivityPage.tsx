import React, { useEffect, useState } from 'react';
import { Download, Plus, Power, Trash2 } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { EmployeeRow } from '../../types';
import {
  AlertBanner,
  LoadingSpinner,
  Modal,
  PageHeader,
  StatCard,
  StatusBadge,
} from '../../components/UI';

export function AdminLoginActivityPage() {
  const [data, setData] = useState<{
    timezone: string;
    today: string;
    events: Array<Record<string, unknown>>;
    employeeSummaries: Array<Record<string, unknown>>;
    missedLoginAlerts: Array<{ employeeId: number; employeeCode: string; fullName: string; ruleName: string; expectedByTime: string }>;
    summary: Record<string, number>;
  } | null>(null);
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [tab, setTab] = useState<'status' | 'history' | 'sessions' | 'rules'>('status');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [empId, setEmpId] = useState('');
  const [eventType, setEventType] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');

  // Rule modal
  const [ruleModal, setRuleModal] = useState(false);
  const [ruleForm, setRuleForm] = useState({ name: '', expectedByTime: '09:30', employeeId: '', daysOfWeek: [1, 2, 3, 4, 5] });

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (empId) qs.set('employeeId', empId);
      if (eventType !== 'all') qs.set('eventType', eventType);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (search.trim()) qs.set('search', search.trim());

      const [actRes, sessRes, ruleRes, empRes] = await Promise.all([
        apiFetch<NonNullable<typeof data>>(`/api/login-activity?${qs.toString()}`),
        apiFetch<{ sessions: Array<Record<string, unknown>> }>('/api/login-activity/sessions').catch(() => ({ sessions: [] })),
        apiFetch<{ rules: Array<Record<string, unknown>> }>('/api/login-activity/rules'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
      ]);
      setData(actRes);
      setSessions(sessRes.sessions);
      setRules(ruleRes.rules);
      setEmployees(empRes.employees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load login activity');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [empId, eventType, startDate, endDate]);

  const terminateSession = async (sessionId: number) => {
    try {
      await apiFetch(`/api/login-activity/sessions/${sessionId}/terminate`, { method: 'POST' });
      setSuccess('Session terminated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to terminate session');
    }
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/login-activity/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: ruleForm.name,
          expectedByTime: ruleForm.expectedByTime,
          employeeId: ruleForm.employeeId ? Number(ruleForm.employeeId) : null,
          daysOfWeek: ruleForm.daysOfWeek,
          isActive: true,
        }),
      });
      setRuleModal(false);
      setRuleForm({ name: '', expectedByTime: '09:30', employeeId: '', daysOfWeek: [1, 2, 3, 4, 5] });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create rule');
    }
  };

  const deleteRule = async (id: number) => {
    await apiFetch(`/api/login-activity/rules/${id}`, { method: 'DELETE' });
    await load();
  };

  if (loading && !data) return <LoadingSpinner />;
  if (!data) return null;

  return (
    <div>
      <PageHeader
        title="Login & Logout Activity"
        subtitle={`Authentication tracking, active sessions, and missed-login rules (${data.timezone}). Login records are separate from Attendance.`}
        actions={
          <a
            href="/api/reports/login_activity/export?format=csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export CSV
          </a>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <StatCard label="Logged In Today" value={data.summary.loggedInToday} tone="emerald" />
        <StatCard label="Did Not Log In Today" value={data.summary.didNotLogInToday} tone="slate" />
        <StatCard label="Active Sessions" value={data.summary.activeSessionsNow} tone="blue" />
        <StatCard label="Inactive (7d+)" value={data.summary.inactivePeriodCount} tone="amber" />
        <StatCard label="Failed Attempts Today" value={data.summary.failedAttemptsToday} tone={data.summary.failedAttemptsToday > 0 ? 'rose' : 'slate'} />
        <StatCard label="Missed Rule Alerts" value={data.summary.missedRuleAlertsCount} tone={data.summary.missedRuleAlertsCount > 0 ? 'amber' : 'slate'} />
      </div>

      {data.missedLoginAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-5 text-xs text-amber-900">
          <strong>Missed Expected Login Alerts (Not Attendance Absence): </strong>
          {data.missedLoginAlerts.map((m) => `${m.fullName} (expected by ${m.expectedByTime})`).join(', ')}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 mb-4">
        {[
          { id: 'status', label: 'Employee Status' },
          { id: 'history', label: 'Full Login History' },
          { id: 'sessions', label: `Active Sessions (${sessions.length})` },
          { id: 'rules', label: 'Expected Login Rules' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-2 text-xs font-medium border-b-2 ${
              tab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'status' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Login</th>
                  <th className="px-4 py-3">Last Logout</th>
                  <th className="px-4 py-3">Today Logins / Fails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.employeeSummaries.map((s) => (
                  <tr key={String(s.employee_id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(s.full_name)}</div>
                      <div className="text-slate-500">{String(s.employee_code)} • {String(s.department_name || '—')}</div>
                    </td>
                    <td className="px-4 py-3">@{String(s.username || 'none')} ({String(s.account_status || 'none')})</td>
                    <td className="px-4 py-3"><StatusBadge status={String(s.loginStatus)} /></td>
                    <td className="px-4 py-3">{formatDateTime(s.last_login_at as string, data.timezone)}</td>
                    <td className="px-4 py-3">{formatDateTime(s.last_logout_at as string, data.timezone)}</td>
                    <td className="px-4 py-3">{String(s.logins_today)} / <span className="text-rose-600">{String(s.failed_today)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div>
          <div className="bg-white rounded-xl border border-slate-200 p-3 mb-4 grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="Search user, IP..." className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            <select value={empId} onChange={(e) => setEmpId(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="">All Employees</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
            <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="all">All Events</option>
              <option value="login_success">Login Success</option>
              <option value="login_failed">Login Failed</option>
              <option value="logout_manual">Manual Logout</option>
              <option value="session_expired">Session Expired</option>
              <option value="session_terminated">Session Terminated</option>
              <option value="account_locked">Account Locked</option>
              <option value="account_disabled">Account Disabled</option>
            </select>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">User / Employee</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Device & IP</th>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Duration</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.events.map((ev) => (
                    <tr key={String(ev.id)}>
                      <td className="px-4 py-2.5 font-medium">{String(ev.employee_name || ev.identifier_attempted)}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={String(ev.event_type)} /></td>
                      <td className="px-4 py-2.5">{String(ev.device_info || '—')} • {String(ev.ip_address || '—')}</td>
                      <td className="px-4 py-2.5">{formatDateTime(String(ev.created_at), data.timezone)}</td>
                      <td className="px-4 py-2.5">{ev.duration_seconds ? `${ev.duration_seconds}s` : '—'}</td>
                      <td className="px-4 py-2.5 text-slate-500">{String(ev.failure_reason || '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Device & IP</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Last Activity</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessions.map((s) => (
                <tr key={String(s.id)}>
                  <td className="px-4 py-3 font-medium">{String(s.employee_name || s.username)}</td>
                  <td className="px-4 py-3">{String(s.device_info)} • {String(s.ip_address)}</td>
                  <td className="px-4 py-3">{formatDateTime(String(s.created_at), data.timezone)}</td>
                  <td className="px-4 py-3">{formatDateTime(String(s.last_activity_at), data.timezone)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => terminateSession(Number(s.id))} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-medium">
                      <Power className="w-3.5 h-3.5" /> Terminate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'rules' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Expected Login Rules</h3>
            <button type="button" onClick={() => setRuleModal(true)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {rules.map((r) => (
              <div key={String(r.id)} className="py-2.5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{String(r.name)}</div>
                  <div className="text-slate-500">Expected by {String(r.expected_by_time)} • Scope: {String(r.employee_name || r.department_name || 'All Active Employees')}</div>
                </div>
                <button type="button" onClick={() => deleteRule(Number(r.id))} className="text-slate-400 hover:text-rose-600">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={ruleModal} onClose={() => setRuleModal(false)} title="Create Expected Login Rule">
        <form onSubmit={createRule} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Rule Name *</label>
            <input required value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} placeholder="e.g. Morning Portal Check-in" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Expected Login By Time *</label>
            <input type="time" required value={ruleForm.expectedByTime} onChange={(e) => setRuleForm({ ...ruleForm, expectedByTime: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Specific Employee (leave blank for all)</label>
            <select value={ruleForm.employeeId} onChange={(e) => setRuleForm({ ...ruleForm, employeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">All Active Employees</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRuleModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Create Rule</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
