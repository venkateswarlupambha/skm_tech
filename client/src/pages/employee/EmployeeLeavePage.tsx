import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../../components/UI';

export function EmployeeLeavePage() {
  const [requests, setRequests] = useState<Array<Record<string, unknown>>>([]);
  const [balances, setBalances] = useState<Array<{ leaveTypeId: number; name: string; allowance: number; used: number; remaining: number }>>([]);
  const [holidays, setHolidays] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ leaveTypeId: '', startDate: '', endDate: '', reason: '' });
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [meRes, holRes] = await Promise.all([
        apiFetch<{ requests: Array<Record<string, unknown>>; balances: typeof balances }>('/api/leave/me'),
        apiFetch<{ holidays: Array<Record<string, unknown>> }>('/api/leave/holidays'),
      ]);
      setRequests(meRes.requests);
      setBalances(meRes.balances);
      setHolidays(holRes.holidays);
      if (!form.leaveTypeId && meRes.balances[0]) {
        setForm((f) => ({ ...f, leaveTypeId: String(meRes.balances[0].leaveTypeId) }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leave');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/leave/request', {
        method: 'POST',
        body: JSON.stringify({
          leaveTypeId: Number(form.leaveTypeId),
          startDate: form.startDate,
          endDate: form.endDate,
          reason: form.reason,
        }),
      });
      setOpen(false);
      setForm({ leaveTypeId: String(balances[0]?.leaveTypeId || ''), startDate: '', endDate: '', reason: '' });
      setSuccess('Leave request submitted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Leave request failed');
    }
  };

  return (
    <div>
      <PageHeader
        title="My Leave & Holidays"
        subtitle="Check leave balances, request time off, and view company holidays"
        actions={
          <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> Request Leave
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {balances.map((b) => (
          <StatCard key={b.leaveTypeId} label={b.name} value={`${b.remaining}d`} sub={`Used ${b.used} / ${b.allowance} days`} tone="blue" />
        ))}
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">My Leave Requests</h3>
            {requests.length === 0 ? <EmptyState title="No leave requests yet" /> : (
              <div className="divide-y divide-slate-100 text-xs">
                {requests.filter((r)=>{const q=search.toLowerCase().trim(); return !q||[r.leave_type_name,r.start_date,r.end_date,r.status,r.reason].some(v=>String(v??"").toLowerCase().includes(q));}).map((r) => (
                  <div key={String(r.id)} className="py-2.5 flex justify-between items-center">
                    <div>
                      <div className="font-semibold text-slate-900">{String(r.leave_type_name)} ({String(r.total_days)}d)</div>
                      <div className="text-slate-500">{String(r.start_date)} → {String(r.end_date)} • {String(r.reason)}</div>
                    </div>
                    <StatusBadge status={String(r.status)} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Company & Public Holidays</h3>
            {holidays.length === 0 ? <p className="text-xs text-slate-500">No holidays listed.</p> : (
              <div className="divide-y divide-slate-100 text-xs">
                {holidays.filter((h)=>{const q=search.toLowerCase().trim(); return !q||[h.name,h.holiday_date,h.holiday_type].some(v=>String(v??"").toLowerCase().includes(q));}).map((h) => (
                  <div key={String(h.id)} className="py-2 flex justify-between">
                    <span className="font-medium text-slate-800">{String(h.name)}</span>
                    <span className="font-mono text-slate-500">{String(h.holiday_date)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Request Leave">
        <form onSubmit={submitLeave} className="space-y-3">
          <select required value={form.leaveTypeId} onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            {balances.map((b) => <option key={b.leaveTypeId} value={b.leaveTypeId}>{b.name} ({b.remaining}d left)</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="date" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <textarea required rows={3} placeholder="Reason *" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit Request</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
