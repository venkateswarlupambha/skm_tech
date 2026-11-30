import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck, Megaphone, Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import { AlertBanner, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';
import { useAuth } from '../../context/AuthContext';
import { useRefreshOnFocus } from '../../hooks/useRefreshOnFocus';

export function AdminNotificationsPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [tab, setTab] = useState<'notifications' | 'announcements'>('notifications');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [annOpen, setAnnOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [annForm, setAnnForm] = useState({
    title: '',
    content: '',
    targetScope: 'all',
    targetIds: [] as number[],
    status: 'published',
  });

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [nRes, aRes, eRes, dRes] = await Promise.all([
        apiFetch<{ notifications: Array<Record<string, unknown>> }>('/api/comms/notifications'),
        apiFetch<{ announcements: Array<Record<string, unknown>> }>('/api/comms/announcements?all=true'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
      ]);
      setNotifications(nRes.notifications);
      setAnnouncements(aRes.announcements);
      setEmployees(eRes.employees);
      setDepartments(dRes.departments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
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

  const markRead = async (id: number, linkUrl?: string) => {
    await apiFetch(`/api/comms/notifications/${id}/read`, { method: 'POST' });
    await refreshUser();
    if (linkUrl) navigate(linkUrl);
    else await load();
  };

  const markAllRead = async () => {
    await apiFetch('/api/comms/notifications/read-all', { method: 'POST' });
    await refreshUser();
    await load();
  };

  const createAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/comms/announcements', {
        method: 'POST',
        body: JSON.stringify(annForm),
      });
      setAnnOpen(false);
      setAnnForm({ title: '', content: '', targetScope: 'all', targetIds: [], status: 'published' });
      setSuccess('Announcement saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save announcement');
    }
  };

  return (
    <div>
      <PageHeader
        title="Notifications & Announcements"
        subtitle="Manage operational alerts and broadcast internal announcements to employees or departments"
        actions={
          <div className="flex gap-2">
            <button type="button" onClick={markAllRead} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              <CheckCheck className="w-4 h-4" /> Mark All Read
            </button>
            <button type="button" onClick={() => setAnnOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> New Announcement
            </button>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search notifications..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      <div className="flex gap-2 border-b border-slate-200 mb-4">
        <button type="button" onClick={() => setTab('notifications')} className={`px-3 py-2 text-xs font-medium border-b-2 ${tab === 'notifications' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-600'}`}>
          My Notifications ({notifications.length})
        </button>
        <button type="button" onClick={() => setTab('announcements')} className={`px-3 py-2 text-xs font-medium border-b-2 ${tab === 'announcements' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-600'}`}>
          Announcements ({announcements.length})
        </button>
      </div>

      {loading ? <LoadingSpinner /> : tab === 'notifications' ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
          {notifications.length === 0 ? <p className="p-6 text-xs text-slate-500">No notifications.</p> : notifications.map((n) => (
            <div
              key={String(n.id)}
              onClick={() => markRead(Number(n.id), String(n.link_url || ''))}
              className={`p-4 flex items-start justify-between gap-3 cursor-pointer hover:bg-slate-50 ${Number(n.is_read) === 0 ? 'bg-blue-50/40' : ''}`}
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
      ) : (
        <div className="space-y-3">
          {announcements.map((a) => (
            <div key={String(a.id)} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-semibold text-slate-900">{String(a.title)}</h3>
                  <StatusBadge status={String(a.status)} />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 capitalize">Target: {String(a.target_scope)}</span>
                  <button type="button" onClick={async () => { await apiFetch(`/api/comms/announcements/${a.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-700 mt-2 whitespace-pre-wrap">{String(a.content)}</p>
            </div>
          ))}
        </div>
      )}

      <Modal open={annOpen} onClose={() => setAnnOpen(false)} title="Create Announcement">
        <form onSubmit={createAnnouncement} className="space-y-3">
          <input required placeholder="Announcement Title *" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <textarea required rows={4} placeholder="Message content *" value={annForm.content} onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={annForm.targetScope} onChange={(e) => setAnnForm({ ...annForm, targetScope: e.target.value, targetIds: [] })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="all">All Employees</option>
              <option value="departments">Selected Departments</option>
              <option value="employees">Selected Employees</option>
            </select>
            <select value={annForm.status} onChange={(e) => setAnnForm({ ...annForm, status: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="published">Publish Immediately</option>
              <option value="draft">Save as Draft</option>
              <option value="archived">Archive</option>
            </select>
          </div>
          {annForm.targetScope === 'departments' && (
            <select multiple size={4} value={annForm.targetIds.map(String)} onChange={(e) => setAnnForm({ ...annForm, targetIds: Array.from(e.target.selectedOptions, (o) => Number(o.value)) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          {annForm.targetScope === 'employees' && (
            <select multiple size={4} value={annForm.targetIds.map(String)} onChange={(e) => setAnnForm({ ...annForm, targetIds: Array.from(e.target.selectedOptions, (o) => Number(o.value)) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAnnOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Create</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
