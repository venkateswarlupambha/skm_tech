import React, { useEffect, useState } from 'react';
import { Play, Square, Coffee, FileEdit } from 'lucide-react';
import { apiFetch, formatDateTime, formatDurationMinutes } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeAttendancePage() {
  const [data, setData] = useState<{
    timezone: string;
    records: Array<Record<string, unknown>>;
    corrections: Array<Record<string, unknown>>;
    openRecord: Record<string, unknown> | null;
    openBreak: Record<string, unknown> | null;
  } | null>(null);
  const [month, setMonth] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [corrOpen, setCorrOpen] = useState(false);
  const [corrForm, setCorrForm] = useState({
    attendanceDate: new Date().toISOString().slice(0, 10),
    proposedClockIn: '',
    proposedClockOut: '',
    proposedBreakMinutes: 60,
    reason: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      const res = await apiFetch<NonNullable<typeof data>>(`/api/attendance/me?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [month, year]);

  const attAction = async (endpoint: string, label: string) => {
    setError(null);
    try {
      await apiFetch(`/api/attendance/${endpoint}`, { method: 'POST', body: JSON.stringify({}) });
      setSuccess(`${label} recorded.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    }
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({
          attendanceDate: corrForm.attendanceDate,
          proposedClockIn: `${corrForm.attendanceDate}T${corrForm.proposedClockIn}:00Z`,
          proposedClockOut: corrForm.proposedClockOut ? `${corrForm.attendanceDate}T${corrForm.proposedClockOut}:00Z` : null,
          proposedBreakMinutes: Number(corrForm.proposedBreakMinutes),
          reason: corrForm.reason,
        }),
      });
      setCorrOpen(false);
      setSuccess('Attendance correction request submitted for Admin review.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    }
  };

  if (loading && !data) return <LoadingSpinner />;
  if (!data) return null;

  const isClockedIn = Boolean(data.openRecord);
  const onBreak = Boolean(data.openBreak);

  return (
    <div>
      <PageHeader
        title="My Attendance"
        subtitle={`Clock in, manage breaks, view working hours, and request corrections (${data.timezone})`}
        actions={
          <div className="flex flex-wrap gap-2">
            {!isClockedIn && (
              <button type="button" onClick={() => attAction('clock-in', 'Clock In')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                <Play className="w-3.5 h-3.5" /> Clock In
              </button>
            )}
            {isClockedIn && !onBreak && (
              <button type="button" onClick={() => attAction('break-start', 'Start Break')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-white text-xs font-semibold">
                <Coffee className="w-3.5 h-3.5" /> Start Break
              </button>
            )}
            {isClockedIn && onBreak && (
              <button type="button" onClick={() => attAction('break-end', 'End Break')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                <Coffee className="w-3.5 h-3.5" /> End Break
              </button>
            )}
            {isClockedIn && !onBreak && (
              <button type="button" onClick={() => attAction('clock-out', 'Clock Out')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold">
                <Square className="w-3.5 h-3.5" /> Clock Out
              </button>
            )}
            <button type="button" onClick={() => setCorrOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              <FileEdit className="w-3.5 h-3.5" /> Request Correction
            </button>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="bg-white rounded-xl border border-slate-200 p-3 mb-4 flex gap-3">
        <select value={month} onChange={(e) => setMonth(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Months</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{new Date(2025, m - 1, 1).toLocaleString('en', { month: 'long' })}</option>
          ))}
        </select>
        <input type="number" value={year} onChange={(e) => setYear(e.target.value)} className="w-24 px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
      </div>

      {data.records.length === 0 ? <EmptyState title="No attendance records for selected period" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Clock In</th>
                  <th className="px-4 py-3">Clock Out</th>
                  <th className="px-4 py-3">Break</th>
                  <th className="px-4 py-3">Working Hours</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.records.filter((r)=>{const q=search.toLowerCase().trim(); return !q||[r.attendance_date,r.status,r.notes].some(v=>String(v??"").toLowerCase().includes(q));}).map((r) => (
                  <tr key={String(r.id)}>
                    <td className="px-4 py-3 font-medium">{String(r.attendance_date)}</td>
                    <td className="px-4 py-3">{formatDateTime(r.clock_in_at as string, data.timezone)}</td>
                    <td className="px-4 py-3">{formatDateTime(r.clock_out_at as string, data.timezone)}</td>
                    <td className="px-4 py-3">{formatDurationMinutes(Number(r.total_break_minutes))}</td>
                    <td className="px-4 py-3 font-semibold">{formatDurationMinutes(Number(r.total_work_minutes))}</td>
                    <td className="px-4 py-3"><StatusBadge status={String(r.status)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={corrOpen} onClose={() => setCorrOpen(false)} title="Request Attendance Correction">
        <form onSubmit={submitCorrection} className="space-y-3">
          <input type="date" required value={corrForm.attendanceDate} onChange={(e) => setCorrForm({ ...corrForm, attendanceDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium mb-1">Proposed Clock In *</label>
              <input type="time" required value={corrForm.proposedClockIn} onChange={(e) => setCorrForm({ ...corrForm, proposedClockIn: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Proposed Clock Out</label>
              <input type="time" value={corrForm.proposedClockOut} onChange={(e) => setCorrForm({ ...corrForm, proposedClockOut: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <textarea required rows={3} placeholder="Reason for correction *" value={corrForm.reason} onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCorrOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit Request</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
