import { useEffect, useState } from 'react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeLoginActivityPage() {
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [timezone, setTimezone] = useState('Europe/London');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ timezone: string; events: Array<Record<string, unknown>> }>('/api/login-activity/me');
        setTimezone(res.timezone);
        setEvents(res.events);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load login activity');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <PageHeader title="My Login Activity" subtitle={`Your personal portal sign-in and session history (${timezone})`} />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>
      {loading ? <LoadingSpinner /> : events.length === 0 ? <EmptyState title="No login events recorded" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">IP Address</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Session Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.filter((e)=>{const q=search.toLowerCase().trim(); return !q||[e.event_type,e.device_info,e.ip_address,e.failure_reason].some(v=>String(v??"").toLowerCase().includes(q));}).map((e) => (
                  <tr key={String(e.id)}>
                    <td className="px-4 py-3"><StatusBadge status={String(e.event_type)} /></td>
                    <td className="px-4 py-3">{String(e.device_info || '—')}</td>
                    <td className="px-4 py-3">{String(e.ip_address || '—')}</td>
                    <td className="px-4 py-3">{formatDateTime(String(e.created_at), timezone)}</td>
                    <td className="px-4 py-3">{e.duration_seconds ? `${e.duration_seconds}s` : '—'}</td>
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
