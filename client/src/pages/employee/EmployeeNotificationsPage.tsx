import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck, Megaphone } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';
import { useAuth } from '../../context/AuthContext';
import { useRefreshOnFocus } from '../../hooks/useRefreshOnFocus';

export function EmployeeNotificationsPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [nRes, aRes] = await Promise.all([
        apiFetch<{ notifications: Array<Record<string, unknown>> }>('/api/comms/notifications'),
        apiFetch<{ announcements: Array<Record<string, unknown>> }>('/api/comms/announcements'),
      ]);
      setNotifications(nRes.notifications);
      setAnnouncements(aRes.announcements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useRefreshOnFocus(async () => {
    await load(true);
    await refreshUser();
  });

  const markRead = async (id: number, link?: string) => {
    await apiFetch(`/api/comms/notifications/${id}/read`, { method: 'POST' });
    await refreshUser();
    if (link) navigate(link);
    else await load();
  };

  const markAllRead = async () => {
    await apiFetch('/api/comms/notifications/read-all', { method: 'POST' });
    await refreshUser();
    await load();
  };

  const markAnnRead = async (id: number) => {
    await apiFetch(`/api/comms/announcements/${id}/read`, { method: 'POST' });
    await load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Announcements"
        subtitle="Stay updated on shifts, tasks, leave decisions, payslips, and company news"
        actions={
          <button type="button" onClick={markAllRead} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search notifications..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
            <div className="px-4 py-3 font-semibold text-sm text-slate-900">Notification History</div>
            {notifications.length === 0 ? <p className="p-6 text-xs text-slate-500">No notifications yet.</p> : notifications.map((n) => (
              <div
                key={String(n.id)}
                onClick={() => markRead(Number(n.id), String(n.link_url || ''))}
                className={`p-4 flex justify-between gap-3 cursor-pointer hover:bg-slate-50 ${Number(n.is_read) === 0 ? 'bg-blue-50/40' : ''}`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">{String(n.title)}</span>
                    <StatusBadge status={String(n.category)} />
                    {Number(n.is_read) === 0 && <span className="w-2 h-2 rounded-full bg-blue-600" />}
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{String(n.message)}</p>
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(String(n.created_at))}</span>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-blue-600" /> Announcements
            </h3>
            {announcements.length === 0 ? <p className="text-xs text-slate-500">No active announcements.</p> : announcements.map((a) => (
              <div key={String(a.id)} className={`p-3 rounded-lg border text-xs ${Number(a.is_read) === 0 ? 'bg-blue-50/40 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex justify-between gap-2">
                  <strong className="text-slate-900">{String(a.title)}</strong>
                  {Number(a.is_read) === 0 && (
                    <button type="button" onClick={() => markAnnRead(Number(a.id))} className="text-blue-600 hover:underline">Mark read</button>
                  )}
                </div>
                <p className="text-slate-600 mt-1 whitespace-pre-wrap">{String(a.content)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
