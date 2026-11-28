import { useEffect, useState } from 'react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader } from '../../components/UI';

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (entityType !== 'all') qs.set('entityType', entityType);
      const res = await apiFetch<{ logs: Array<Record<string, unknown>> }>(`/api/admin/audit-logs?${qs.toString()}`);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [entityType]);

  return (
    <div>
      <PageHeader title="System Audit Logs" subtitle="Immutable record of security, authentication, employee, attendance, document, and admin changes" />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-col sm:flex-row gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          placeholder="Search actor, action, details..."
          className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
        <select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="all">All Entities</option>
          <option value="auth">Authentication</option>
          <option value="employee">Employees</option>
          <option value="attendance">Attendance</option>
          <option value="shift_assignment">Shifts</option>
          <option value="timesheet_import">Timesheet Imports</option>
          <option value="document">Documents & Verification</option>
          <option value="payslip">Payslips</option>
          <option value="leave_request">Leave</option>
          <option value="settings">Settings</option>
        </select>
        <button type="button" onClick={load} className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium">Filter</button>
      </div>

      {loading ? <LoadingSpinner /> : logs.length === 0 ? <EmptyState title="No audit entries found" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details & Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={String(l.id)}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatDateTime(String(l.created_at))}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{String(l.actor_name)}</td>
                    <td className="px-4 py-2.5 font-mono text-blue-700">{String(l.action)}</td>
                    <td className="px-4 py-2.5">{String(l.entity_type)} {l.entity_id ? `#${l.entity_id}` : ''}</td>
                    <td className="px-4 py-2.5">
                      <div>{String(l.details)}</div>
                      {l.reason ? <div className="text-slate-500">Reason: {String(l.reason)}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
