import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Check, X, Download } from 'lucide-react';
import { apiFetch, formatDateTime, formatDurationMinutes } from '../../api/client';
import { EmployeeRow } from '../../types';
import {
  AlertBanner,
  EmptyState,
  LoadingSpinner,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/UI';

export function AdminAttendancePage() {
  const [records, setRecords] = useState<Array<Record<string, unknown>>>([]);
  const [corrections, setCorrections] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [timezone, setTimezone] = useState('Europe/London');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [empFilter, setEmpFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()));
  const [statusFilter, setStatusFilter] = useState('all');

  const [addOpen, setAddOpen] = useState(false);
  const [editRecord, setEditRecord] = useState<Record<string, unknown> | null>(null);
  const [addForm, setAddForm] = useState({
    employeeId: '',
    attendanceDate: new Date().toISOString().slice(0, 10),
    clockInAt: '09:00',
    clockOutAt: '18:00',
    totalBreakMinutes: 60,
    notes: '',
  });
  const [editForm, setEditForm] = useState({
    clockInAt: '',
    clockOutAt: '',
    totalBreakMinutes: 0,
    status: 'clocked_out',
    notes: '',
    reason: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (empFilter) qs.set('employeeId', empFilter);
      if (monthFilter) qs.set('month', monthFilter);
      if (yearFilter) qs.set('year', yearFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const [attRes, empRes] = await Promise.all([
        apiFetch<{ timezone: string; records: Array<Record<string, unknown>>; corrections: Array<Record<string, unknown>> }>(
          `/api/attendance?${qs.toString()}`
        ),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
      ]);
      setTimezone(attRes.timezone);
      setRecords(attRes.records);
      setCorrections(attRes.corrections);
      setEmployees(empRes.employees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [empFilter, monthFilter, yearFilter, statusFilter]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: Number(addForm.employeeId),
          attendanceDate: addForm.attendanceDate,
          clockInAt: addForm.clockInAt,
          clockOutAt: addForm.clockOutAt || null,
          totalBreakMinutes: Number(addForm.totalBreakMinutes),
          notes: addForm.notes,
        }),
      });
      setAddOpen(false);
      setSuccess('Attendance record added.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add attendance');
    }
  };

  const openEdit = (r: Record<string, unknown>) => {
    setEditRecord(r);
    setEditForm({
      clockInAt: (r.clock_in_at as string) || '',
      clockOutAt: (r.clock_out_at as string) || '',
      totalBreakMinutes: Number(r.total_break_minutes || 0),
      status: String(r.status || 'clocked_out'),
      notes: String(r.notes || ''),
      reason: '',
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRecord) return;
    setError(null);
    try {
      await apiFetch(`/api/attendance/${editRecord.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          clockInAt: editForm.clockInAt || null,
          clockOutAt: editForm.clockOutAt || null,
          totalBreakMinutes: Number(editForm.totalBreakMinutes),
          status: editForm.status,
          notes: editForm.notes,
          reason: editForm.reason,
        }),
      });
      setEditRecord(null);
      setSuccess('Attendance updated and original record preserved in audit history.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update attendance');
    }
  };

  const reviewCorrection = async (corrId: number, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/attendance/corrections/${corrId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNotes: `Reviewed by Admin (${decision})` }),
      });
      setSuccess(`Correction request ${decision}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed');
    }
  };

  return (
    <div>
      <PageHeader
        title="Attendance Management"
        subtitle={`Monitor clock-ins, breaks, late arrivals, and manage corrections (${timezone})`}
        actions={
          <div className="flex gap-2">
            <a
              href={`/api/reports/attendance/export?format=csv&year=${yearFilter}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="w-4 h-4" /> Export CSV
            </a>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
            >
              <Plus className="w-4 h-4" /> Add Attendance
            </button>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="">All Employees</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
        </select>
        <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="">All Months</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{new Date(2025, m - 1, 1).toLocaleString('en', { month: 'long' })}</option>
          ))}
        </select>
        <input type="number" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} placeholder="Year" className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="all">All Statuses</option>
          <option value="clocked_in">Clocked In</option>
          <option value="on_break">On Break</option>
          <option value="clocked_out">Clocked Out</option>
          <option value="late">Late</option>
          <option value="early_departure">Early Departure</option>
          <option value="incomplete">Incomplete</option>
          <option value="absent">Absent</option>
        </select>
      </div>

      {/* Pending Corrections */}
      {corrections.some((c) => c.status === 'pending') && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 mb-6">
          <h3 className="text-sm font-semibold text-amber-900 mb-2">Pending Correction Requests</h3>
          <div className="space-y-2">
            {corrections.filter((c) => c.status === 'pending').map((c) => (
              <div key={String(c.id)} className="bg-white rounded-lg border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-slate-900">{String(c.employee_name)} ({String(c.attendance_date)})</div>
                  <div className="text-slate-600">Proposed: {String(c.proposed_clock_in)} → {String(c.proposed_clock_out || '—')} • Reason: {String(c.reason)}</div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => reviewCorrection(Number(c.id), 'approved')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium">
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button type="button" onClick={() => reviewCorrection(Number(c.id), 'rejected')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium">
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <LoadingSpinner />
      ) : records.length === 0 ? (
        <EmptyState title="No attendance records found" />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Clock In</th>
                  <th className="px-4 py-3">Clock Out</th>
                  <th className="px-4 py-3">Break</th>
                  <th className="px-4 py-3">Work Hours</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.filter((r)=>{const q=search.toLowerCase().trim(); return !q||[r.employee_name,r.employee_code,r.status,r.attendance_date,r.notes].some(v=>String(v??"").toLowerCase().includes(q));}).map((r) => (
                  <tr key={String(r.id)} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(r.employee_name)}</div>
                      <div className="text-slate-500">{String(r.employee_code)}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{String(r.attendance_date)}</td>
                    <td className="px-4 py-3">{formatDateTime(r.clock_in_at as string, timezone)}</td>
                    <td className="px-4 py-3">{formatDateTime(r.clock_out_at as string, timezone)}</td>
                    <td className="px-4 py-3">{formatDurationMinutes(Number(r.total_break_minutes))}</td>
                    <td className="px-4 py-3 font-semibold">{formatDurationMinutes(Number(r.total_work_minutes))}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={String(r.status)} />
                      {Number(r.is_corrected) === 1 && <span className="ml-1 text-[10px] text-indigo-600 font-medium">(Edited)</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{String(r.record_source)}</td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => openEdit(r)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Attendance Record">
        <form onSubmit={handleAdd} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Employee *</label>
            <select required value={addForm.employeeId} onChange={(e) => setAddForm({ ...addForm, employeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">Select employee</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Date *</label>
              <input type="date" required value={addForm.attendanceDate} onChange={(e) => setAddForm({ ...addForm, attendanceDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Break Minutes</label>
              <input type="number" min={0} value={addForm.totalBreakMinutes} onChange={(e) => setAddForm({ ...addForm, totalBreakMinutes: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Clock In (HH:MM) *</label>
              <input type="time" required value={addForm.clockInAt} onChange={(e) => setAddForm({ ...addForm, clockInAt: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Clock Out (HH:MM)</label>
              <input type="time" value={addForm.clockOutAt} onChange={(e) => setAddForm({ ...addForm, clockOutAt: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <input value={addForm.notes} onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Record</button>
          </div>
        </form>
      </Modal>

      {/* Edit Modal */}
      <Modal open={Boolean(editRecord)} onClose={() => setEditRecord(null)} title="Correct Attendance Record">
        <form onSubmit={handleEdit} className="space-y-3">
          <p className="text-xs text-slate-500">Original timestamps are preserved automatically in correction & audit history.</p>
          <div>
            <label className="block text-xs font-medium mb-1">Clock In (ISO Timestamp)</label>
            <input value={editForm.clockInAt} onChange={(e) => setEditForm({ ...editForm, clockInAt: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Clock Out (ISO Timestamp)</label>
            <input value={editForm.clockOutAt} onChange={(e) => setEditForm({ ...editForm, clockOutAt: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Break Minutes</label>
              <input type="number" min={0} value={editForm.totalBreakMinutes} onChange={(e) => setEditForm({ ...editForm, totalBreakMinutes: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="clocked_in">Clocked In</option>
                <option value="clocked_out">Clocked Out</option>
                <option value="late">Late</option>
                <option value="early_departure">Early Departure</option>
                <option value="incomplete">Incomplete</option>
                <option value="absent">Absent</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Correction Reason *</label>
            <input required value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} placeholder="Reason for audit log..." className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditRecord(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Apply Correction</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
