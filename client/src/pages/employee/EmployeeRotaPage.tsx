import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeRotaPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [search, setSearch] = useState('');
  const [shifts, setShifts] = useState<Array<Record<string, unknown>>>([]);
  const [holidays, setHolidays] = useState<Array<Record<string, unknown>>>([]);
  const [swaps, setSwaps] = useState<Array<Record<string, unknown>>>([]);
  const [availability, setAvailability] = useState<Array<Record<string, unknown>>>([]);
  const [peers, setPeers] = useState<Array<{ id: number; full_name: string; employee_code: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [swapModal, setSwapModal] = useState(false);
  const [availModal, setAvailModal] = useState(false);
  const [swapForm, setSwapForm] = useState({ requesterShiftId: '', targetEmployeeId: '', reason: '' });
  const [availForm, setAvailForm] = useState({ specificDate: '', isAvailable: true, preferredStartTime: '09:00', preferredEndTime: '18:00', notes: '' });

  const load = async () => {
    setLoading(true);
    try {
      const mStr = String(month + 1).padStart(2, '0');
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const startDate = `${year}-${mStr}-01`;
      const endDate = `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`;

      const [calRes, swapRes, avRes, peerRes] = await Promise.all([
        apiFetch<{ shifts: Array<Record<string, unknown>>; holidays: Array<Record<string, unknown>> }>(
          `/api/shifts/calendar?startDate=${startDate}&endDate=${endDate}`
        ),
        apiFetch<{ swaps: Array<Record<string, unknown>> }>('/api/shifts/swaps'),
        apiFetch<{ availability: Array<Record<string, unknown>> }>('/api/shifts/availability'),
        apiFetch<{ peers: typeof peers }>('/api/shifts/swap-peers'),
      ]);
      setShifts(calRes.shifts);
      setHolidays(calRes.holidays);
      setSwaps(swapRes.swaps);
      setAvailability(avRes.availability);
      setPeers(peerRes.peers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rota');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [year, month]);

  const submitSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/shifts/swaps', {
        method: 'POST',
        body: JSON.stringify({
          requesterShiftId: Number(swapForm.requesterShiftId),
          targetEmployeeId: swapForm.targetEmployeeId ? Number(swapForm.targetEmployeeId) : null,
          reason: swapForm.reason,
        }),
      });
      setSwapModal(false);
      setSuccess('Shift swap request submitted for Admin approval.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap request failed');
    }
  };

  const submitAvail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/shifts/availability', {
        method: 'POST',
        body: JSON.stringify({
          ...availForm,
          specificDate: availForm.specificDate || null,
        }),
      });
      setAvailModal(false);
      setSuccess('Availability preference submitted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Availability submission failed');
    }
  };

  return (
    <div>
      <PageHeader
        title="My Rota & Availability"
        subtitle="View historical, current, and future shifts; request shift swaps or submit availability"
        actions={
          <div className="flex gap-2">
            <button type="button" onClick={() => setAvailModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              <CalendarCheck className="w-4 h-4" /> Submit Availability
            </button>
            <button type="button" onClick={() => setSwapModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              <ArrowLeftRight className="w-4 h-4" /> Request Shift Swap
            </button>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Month & Year Navigation */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 mb-5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => month === 0 ? (setMonth(11), setYear(year - 1)) : setMonth(month - 1)} className="p-1.5 rounded border border-slate-300"><ChevronLeft className="w-4 h-4" /></button>
        <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white">
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{new Date(2025, i, 1).toLocaleString('en', { month: 'long' })}</option>)}
        </select>
        <input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())} className="w-20 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold" />
        <button type="button" onClick={() => month === 11 ? (setMonth(0), setYear(year + 1)) : setMonth(month + 1)} className="p-1.5 rounded border border-slate-300"><ChevronRight className="w-4 h-4" /></button>
        <button type="button" onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth()); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-medium">Today</button>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Assigned Shifts & Holidays</h3>
            {shifts.length === 0 && holidays.length === 0 ? <EmptyState title="No shifts scheduled for this month" /> : (
              <div className="divide-y divide-slate-100 text-xs">
                {holidays.map((h) => (
                  <div key={`h-${h.id}`} className="py-2 flex justify-between text-emerald-700 font-medium">
                    <span>{String(h.holiday_date)} — ★ {String(h.name)}</span>
                    <span className="capitalize">{String(h.holiday_type)} Holiday</span>
                  </div>
                ))}
                {shifts.filter((s)=>{const q=search.toLowerCase().trim(); return !q||[s.shift_date,s.shift_type_name,s.start_time,s.end_time,s.status,s.notes].some(v=>String(v??"").toLowerCase().includes(q));}).map((s) => (
                  <div key={String(s.id)} className="py-2.5 flex justify-between items-center gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ backgroundColor: String(s.color || (String(s.status) === 'completed' ? '#059669' : String(s.status) === 'cancelled' ? '#64748b' : '#2563eb')) }} />
                      <div>
                        <div className="font-semibold text-slate-900">{String(s.shift_date)} — {String(s.shift_type_name)}</div>
                        <div className="text-slate-500">{String(s.start_time)} - {String(s.end_time)} (Break {String(s.break_minutes)}m)</div>
                      </div>
                    </div>
                    <StatusBadge status={String(s.status)} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">My Shift Swap Requests</h3>
              {swaps.length === 0 ? <p className="text-xs text-slate-500">No swap requests.</p> : (
                <div className="divide-y divide-slate-100 text-xs">
                  {swaps.map((sw) => (
                    <div key={String(sw.id)} className="py-2 flex justify-between">
                      <span>{String(sw.requester_shift_date)} ({String(sw.reason)})</span>
                      <StatusBadge status={String(sw.status)} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">My Availability Submissions</h3>
              {availability.length === 0 ? <p className="text-xs text-slate-500">No availability submitted.</p> : (
                <div className="divide-y divide-slate-100 text-xs">
                  {availability.map((av) => (
                    <div key={String(av.id)} className="py-2 flex justify-between">
                      <span>{String(av.specific_date || `Weekday #${av.day_of_week}`)} ({av.is_available ? 'Available' : 'Unavailable'})</span>
                      <StatusBadge status={String(av.status)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Modal open={swapModal} onClose={() => setSwapModal(false)} title="Request Shift Swap">
        <form onSubmit={submitSwap} className="space-y-3">
          <select required value={swapForm.requesterShiftId} onChange={(e) => setSwapForm({ ...swapForm, requesterShiftId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Select your shift to swap</option>
            {shifts.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.shift_date)} — {String(s.shift_type_name)} ({String(s.start_time)}-{String(s.end_time)})</option>)}
          </select>
          <select value={swapForm.targetEmployeeId} onChange={(e) => setSwapForm({ ...swapForm, targetEmployeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Any suitable colleague (Admin assigns)</option>
            {peers.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.employee_code})</option>)}
          </select>
          <textarea required rows={3} placeholder="Reason *" value={swapForm.reason} onChange={(e) => setSwapForm({ ...swapForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSwapModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit Swap</button>
          </div>
        </form>
      </Modal>

      <Modal open={availModal} onClose={() => setAvailModal(false)} title="Submit Availability">
        <form onSubmit={submitAvail} className="space-y-3">
          <input type="date" required value={availForm.specificDate} onChange={(e) => setAvailForm({ ...availForm, specificDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={availForm.isAvailable} onChange={(e) => setAvailForm({ ...availForm, isAvailable: e.target.checked })} />
            I am available on this date
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input type="time" value={availForm.preferredStartTime} onChange={(e) => setAvailForm({ ...availForm, preferredStartTime: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="time" value={availForm.preferredEndTime} onChange={(e) => setAvailForm({ ...availForm, preferredEndTime: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <input placeholder="Notes" value={availForm.notes} onChange={(e) => setAvailForm({ ...availForm, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAvailModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
