import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Pencil, Plus, Repeat, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { Department, EmployeeRow, ShiftType } from '../../types';
import { AlertBanner, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

type CalView = 'day' | 'week' | 'month' | 'year';

export function AdminCalendarPage() {
  const now = new Date();
  const [view, setView] = useState<CalView>('month');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-11
  const [selectedDate, setSelectedDate] = useState(now.toISOString().slice(0, 10));

  const [empFilter, setEmpFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [shifts, setShifts] = useState<Array<Record<string, unknown>>>([]);
  const [holidays, setHolidays] = useState<Array<Record<string, unknown>>>([]);
  const [leaves, setLeaves] = useState<Array<Record<string, unknown>>>([]);
  const [swaps, setSwaps] = useState<Array<Record<string, unknown>>>([]);
  const [availability, setAvailability] = useState<Array<Record<string, unknown>>>([]);
  const [shiftTypes, setShiftTypes] = useState<ShiftType[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [assignModal, setAssignModal] = useState(false);
  const [recurringModal, setRecurringModal] = useState(false);
  const [typeModal, setTypeModal] = useState(false);
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [editModal, setEditModal] = useState(false);
  const [editShiftId, setEditShiftId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({
    shiftTypeId: '',
    shiftDate: '',
    startTime: '',
    endTime: '',
    breakMinutes: 60,
    status: 'scheduled' as 'scheduled' | 'completed' | 'cancelled',
    notes: '',
    applyToSeries: false,
    recurringRuleId: null as number | null,
  });

  const [assignForm, setAssignForm] = useState({
    employeeIds: [] as number[],
    departmentId: '',
    shiftTypeId: '',
    startDate: selectedDate,
    endDate: selectedDate,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6] as number[],
    notes: '',
  });

  const [recForm, setRecForm] = useState({
    name: '',
    shiftTypeId: '',
    employeeIds: [] as number[],
    departmentId: '',
    frequency: 'weekly',
    intervalValue: 1,
    daysOfWeek: [1, 2, 3, 4, 5],
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
    notes: '',
  });

  const [newTypeForm, setNewTypeForm] = useState({
    name: '',
    startTime: '09:00',
    endTime: '17:30',
    breakMinutes: 30,
    color: '#0d9488',
  });

  const computeRange = () => {
    if (view === 'year') {
      return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
    }
    if (view === 'month') {
      const mStr = String(month + 1).padStart(2, '0');
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      return { startDate: `${year}-${mStr}-01`, endDate: `${year}-${mStr}-${String(lastDay).padStart(2, '0')}` };
    }
    if (view === 'week') {
      const d = new Date(`${selectedDate}T00:00:00Z`);
      const day = (d.getUTCDay() + 6) % 7; // Monday = 0
      const start = new Date(d);
      start.setUTCDate(d.getUTCDate() - day);
      const end = new Date(start);
      end.setUTCDate(start.getUTCDate() + 6);
      return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
    }
    return { startDate: selectedDate, endDate: selectedDate };
  };

  const load = async () => {
    setLoading(true);
    try {
      const { startDate, endDate } = computeRange();
      const qs = new URLSearchParams({ startDate, endDate });
      if (empFilter) qs.set('employeeId', empFilter);
      if (deptFilter) qs.set('departmentId', deptFilter);
      if (typeFilter) qs.set('shiftTypeId', typeFilter);

      const [calRes, typesRes, empRes, deptRes, swapRes, availRes] = await Promise.all([
        apiFetch<{ shifts: Array<Record<string, unknown>>; holidays: Array<Record<string, unknown>>; leaves: Array<Record<string, unknown>> }>(
          `/api/shifts/calendar?${qs.toString()}`
        ),
        apiFetch<{ shiftTypes: ShiftType[] }>('/api/shifts/types'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
        apiFetch<{ swaps: Array<Record<string, unknown>> }>('/api/shifts/swaps'),
        apiFetch<{ availability: Array<Record<string, unknown>> }>('/api/shifts/availability'),
      ]);
      setShifts(calRes.shifts);
      setHolidays(calRes.holidays);
      setLeaves(calRes.leaves);
      setShiftTypes(typesRes.shiftTypes);
      setEmployees(empRes.employees);
      setDepartments(deptRes.departments);
      setSwaps(swapRes.swaps);
      setAvailability(availRes.availability);
      if (!assignForm.shiftTypeId && typesRes.shiftTypes[0]) {
        setAssignForm((f) => ({ ...f, shiftTypeId: String(typesRes.shiftTypes[0].id) }));
        setRecForm((f) => ({ ...f, shiftTypeId: String(typesRes.shiftTypes[0].id) }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [view, year, month, selectedDate, empFilter, deptFilter, typeFilter]);

  const goToday = () => {
    const t = new Date();
    setYear(t.getFullYear());
    setMonth(t.getMonth());
    setSelectedDate(t.toISOString().slice(0, 10));
  };

  const buildAssignDates = () => {
    const start = new Date(`${assignForm.startDate}T00:00:00Z`);
    const end = new Date(`${assignForm.endDate}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
    const selected = new Set(assignForm.daysOfWeek);
    const dates: string[] = [];
    const cur = new Date(start);
    while (cur <= end) {
      if (selected.has(cur.getUTCDay())) dates.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return dates;
  };

  const handleAssign = async (e: React.FormEvent, allowConflicts = false) => {
    e.preventDefault();
    setError(null);
    const dates = buildAssignDates();
    if (dates.length === 0) {
      setError('Select a valid date range and at least one day.');
      return;
    }
    try {
      const res = await apiFetch<{ createdCount: number; conflicts?: unknown[] }>('/api/shifts/assign', {
        method: 'POST',
        body: JSON.stringify({
          employeeIds: assignForm.employeeIds,
          departmentId: assignForm.departmentId ? Number(assignForm.departmentId) : null,
          shiftTypeId: Number(assignForm.shiftTypeId),
          dates,
          notes: assignForm.notes,
          allowConflicts,
        }),
      });
      setAssignModal(false);
      setSuccess(`${res.createdCount} shift(s) assigned.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign shift');
    }
  };

  const handleRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ createdCount: number }>('/api/shifts/recurring', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          shiftTypeId: Number(recForm.shiftTypeId),
          departmentId: recForm.departmentId ? Number(recForm.departmentId) : null,
        }),
      });
      setRecurringModal(false);
      setSuccess(`Recurring schedule created (${res.createdCount} shifts generated).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create recurring schedule');
    }
  };

  const handleCopyPrevWeek = async () => {
    const curStart = new Date(`${selectedDate}T00:00:00Z`);
    const day = (curStart.getUTCDay() + 6) % 7;
    curStart.setUTCDate(curStart.getUTCDate() - day);
    const prevStart = new Date(curStart);
    prevStart.setUTCDate(curStart.getUTCDate() - 7);
    const prevEnd = new Date(prevStart);
    prevEnd.setUTCDate(prevStart.getUTCDate() + 6);
    try {
      const r = await apiFetch<{ copiedCount: number }>('/api/shifts/copy-period', {
        method: 'POST',
        body: JSON.stringify({
          sourceStartDate: prevStart.toISOString().slice(0, 10),
          sourceEndDate: prevEnd.toISOString().slice(0, 10),
          targetStartDate: curStart.toISOString().slice(0, 10),
        }),
      });
      setSuccess(`Copied ${r.copiedCount} shift(s) from previous week.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Copy failed');
    }
  };

  const deleteShift = async (id: number) => {
    if (!confirm('Delete this shift?')) return;
    await apiFetch(`/api/shifts/${id}`, { method: 'DELETE' });
    await load();
  };

  const reviewAvailability = async (id: number, status: 'approved' | 'rejected') => {
    await apiFetch(`/api/shifts/availability/${id}/review`, { method: 'POST', body: JSON.stringify({ status }) });
    setSuccess(`Availability ${status}.`);
    await load();
  };

  const updateShiftStatus = async (id: number, status: 'scheduled' | 'completed' | 'cancelled') => {
    await apiFetch(`/api/shifts/${id}`, { method: 'PUT', body: JSON.stringify({ status }) });
    setSuccess(`Shift marked ${status}.`);
    await load();
  };

  const openDay = (date: string) => {
    setSelectedDate(date);
    setDayModalDate(date);
  };

  const openAssignForDate = (date: string) => {
    setAssignForm((f) => ({ ...f, startDate: date, endDate: date, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }));
    setDayModalDate(null);
    setAssignModal(true);
  };

  const openEditShift = (s: Record<string, unknown>) => {
    setEditShiftId(Number(s.id));
    setEditForm({
      shiftTypeId: String(s.shift_type_id),
      shiftDate: String(s.shift_date),
      startTime: String(s.start_time),
      endTime: String(s.end_time),
      breakMinutes: Number(s.break_minutes ?? 60),
      status: String(s.status) as 'scheduled' | 'completed' | 'cancelled',
      notes: String(s.notes || ''),
      applyToSeries: false,
      recurringRuleId: s.recurring_rule_id ? Number(s.recurring_rule_id) : null,
    });
    setEditModal(true);
  };

  const handleEditShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShiftId) return;
    try {
      await apiFetch(`/api/shifts/${editShiftId}`, {
        method: 'PUT',
        body: JSON.stringify({
          shiftTypeId: Number(editForm.shiftTypeId),
          shiftDate: editForm.shiftDate,
          startTime: editForm.startTime,
          endTime: editForm.endTime,
          breakMinutes: editForm.breakMinutes,
          status: editForm.status,
          notes: editForm.notes,
          applyToSeries: editForm.applyToSeries,
        }),
      });
      setEditModal(false);
      setEditShiftId(null);
      setSuccess(editForm.applyToSeries ? 'Recurring shift series updated.' : 'Shift updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update shift');
    }
  };

  const createShiftType = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/shifts/types', { method: 'POST', body: JSON.stringify(newTypeForm) });
    setTypeModal(false);
    setSuccess('Custom shift type created.');
    await load();
  };

  const reviewSwap = async (id: number, decision: 'approved' | 'rejected') => {
    await apiFetch(`/api/shifts/swaps/${id}/review`, { method: 'POST', body: JSON.stringify({ decision }) });
    setSuccess(`Shift swap ${decision}.`);
    await load();
  };

  const monthDays = () => {
    const first = new Date(Date.UTC(year, month, 1));
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const startOffset = (first.getUTCDay() + 6) % 7;
    const cells: Array<{ date: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ date: null, dayNum: null });
    for (let d = 1; d <= last; d++) {
      cells.push({
        date: `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  };

  const pendingSwaps = swaps.filter((s) => s.status === 'pending');
  const pendingAvailability = availability.filter((a) => a.status === 'pending');
  const selectedDayShifts = dayModalDate ? shifts.filter((s) => s.shift_date === dayModalDate) : [];
  const selectedDayHolidays = dayModalDate ? holidays.filter((h) => h.holiday_date === dayModalDate) : [];
  const selectedDayLeaves = dayModalDate ? leaves.filter((l) => String(l.start_date) <= dayModalDate! && String(l.end_date) >= dayModalDate!) : [];
  const shiftStatusColor = (status: string) => {
    if (status === 'completed') return '#059669';
    if (status === 'cancelled') return '#64748b';
    return '#2563eb';
  };

  return (
    <div>
      <PageHeader
        title="Calendar & Rota Management"
        subtitle="Schedule shifts across past, current, and future years with recurring rules and conflict checks"
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setTypeModal(true)} className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              + Shift Type
            </button>
            <button type="button" onClick={handleCopyPrevWeek} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              <Copy className="w-3.5 h-3.5" /> Copy Prev Week
            </button>
            <button type="button" onClick={() => setRecurringModal(true)} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              <Repeat className="w-3.5 h-3.5" /> Recurring Rota
            </button>
            <button type="button" onClick={() => setAssignModal(true)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Assign Shift
            </button>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Multi-Year Navigation & Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setYear((y) => y - 1)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50">
              « Prev Year
            </button>
            <button
              type="button"
              onClick={() => {
                if (month === 0) {
                  setMonth(11);
                  setYear((y) => y - 1);
                } else setMonth((m) => m - 1);
              }}
              className="p-1.5 rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white">
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i}>{new Date(2025, i, 1).toLocaleString('en', { month: 'long' })}</option>
              ))}
            </select>
            <input
              type="number"
              min={2000}
              max={2100}
              value={year}
              onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
              className="w-20 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold"
            />
            <button
              type="button"
              onClick={() => {
                if (month === 11) {
                  setMonth(0);
                  setYear((y) => y + 1);
                } else setMonth((m) => m + 1);
              }}
              className="p-1.5 rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setYear((y) => y + 1)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50">
              Next Year »
            </button>
            <button type="button" onClick={goToday} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium">
              Today
            </button>
          </div>

          <div className="flex rounded-lg border border-slate-300 overflow-hidden text-xs font-medium">
            {(['day', 'week', 'month', 'year'] as CalView[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-3 py-1.5 capitalize ${view === v ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
            <option value="">All Employees</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
            <option value="">All Departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
            <option value="">All Shift Types</option>
            {shiftTypes.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
          </select>
        </div>
      </div>

      {/* Pending Actions */}
      {(pendingSwaps.length > 0 || pendingAvailability.length > 0) && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-5">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <h3 className="text-xs font-semibold text-blue-900 uppercase mb-2">Pending Shift Swaps ({pendingSwaps.length})</h3>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {pendingSwaps.length === 0 ? <p className="text-xs text-blue-700">No pending swaps.</p> : pendingSwaps.map((s) => (
                <div key={String(s.id)} className="bg-white rounded-lg border border-blue-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <strong>{String(s.requester_name)}</strong> ({String(s.requester_shift_date)} {String(s.requester_start_time)}-{String(s.requester_end_time)})
                    {s.target_name ? ` ⇄ ${String(s.target_name)}` : ''} — {String(s.reason)}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button type="button" onClick={() => reviewSwap(Number(s.id), 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"><Check className="w-3 h-3" /> Approve</button>
                    <button type="button" onClick={() => reviewSwap(Number(s.id), 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white"><X className="w-3 h-3" /> Reject</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <h3 className="text-xs font-semibold text-amber-900 uppercase mb-2">Pending Availability ({pendingAvailability.length})</h3>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {pendingAvailability.length === 0 ? <p className="text-xs text-amber-700">No pending availability.</p> : pendingAvailability.map((a) => (
                <div key={String(a.id)} className="bg-white rounded-lg border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <strong>{String(a.employee_name || a.employee_id)}</strong> — {String(a.specific_date || `Weekday ${String(a.day_of_week)}`)}
                    <span className={a.is_available ? 'text-emerald-700' : 'text-rose-700'}> ({a.is_available ? 'Available' : 'Unavailable'})</span>
                    {a.notes ? ` — ${String(a.notes)}` : ''}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button type="button" onClick={() => reviewAvailability(Number(a.id), 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"><Check className="w-3 h-3" /> Approve</button>
                    <button type="button" onClick={() => reviewAvailability(Number(a.id), 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white"><X className="w-3 h-3" /> Reject</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-3 mb-4 flex flex-wrap gap-3 text-[11px]">
        <span className="font-semibold text-slate-600">Legend:</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Scheduled</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> Completed</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> Cancelled</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-200 border border-emerald-400" /> Holiday</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-200 border border-amber-400" /> Approved Leave</span>
        <span className="text-slate-500">Click a day to open details and add/manage shifts.</span>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : view === 'month' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center text-xs font-semibold text-slate-600 py-2">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthDays().map((cell, idx) => {
              const dayShifts = cell.date ? shifts.filter((s) => s.shift_date === cell.date) : [];
              const dayHolidays = cell.date ? holidays.filter((h) => h.holiday_date === cell.date) : [];
              return (
                <div
                  key={idx}
                  onClick={() => cell.date && openDay(cell.date)}
                  className={`min-h-[110px] p-1.5 text-[11px] cursor-pointer transition ${
                    cell.date === selectedDate ? 'bg-blue-50/60 ring-1 ring-inset ring-blue-200' : cell.date ? 'bg-white hover:bg-slate-50/70' : 'bg-slate-50/40'
                  }`}
                >
                  {cell.dayNum && (
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-slate-700">{cell.dayNum}</span>
                      {cell.date && <span className="text-[10px] text-slate-400">{dayShifts.length} shift{dayShifts.length !== 1 ? 's' : ''}</span>}
                    </div>
                  )}
                  {dayHolidays.map((h) => (
                    <div key={`h-${h.id}`} className="px-1.5 py-0.5 mb-0.5 rounded bg-emerald-100 text-emerald-800 truncate font-medium">
                      ★ {String(h.name)}
                    </div>
                  ))}
                  {cell.date && leaves.some((l) => String(l.start_date) <= cell.date! && String(l.end_date) >= cell.date!) && (
                    <div className="px-1.5 py-0.5 mb-0.5 rounded bg-amber-100 text-amber-800 truncate font-medium">Leave approved</div>
                  )}
                  {dayShifts.slice(0, 3).map((s) => (
                    <div
                      key={`s-${s.id}`}
                      style={{ borderLeftColor: String(s.color || shiftStatusColor(String(s.status))), backgroundColor: String(s.status) === 'cancelled' ? '#f1f5f9' : undefined }}
                      className="px-1.5 py-0.5 mb-0.5 rounded bg-slate-100 border-l-[3px] text-slate-800 flex items-center justify-between gap-1"
                      title={`${String(s.employee_name)} ${String(s.start_time)}-${String(s.end_time)} (${String(s.status)})`}
                    >
                      <span className="truncate">{String(s.employee_name)} ({String(s.start_time)})</span>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${String(s.status) === 'completed' ? 'bg-emerald-500' : String(s.status) === 'cancelled' ? 'bg-slate-400' : 'bg-blue-500'}`} />
                    </div>
                  ))}
                  {dayShifts.length > 3 && <div className="text-[10px] text-blue-600 font-medium">+{dayShifts.length - 3} more</div>}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            {view === 'year' ? `Yearly Schedule (${year})` : view === 'week' ? `Weekly Schedule (${selectedDate})` : `Daily Schedule (${selectedDate})`} — {shifts.length} shifts, {holidays.length} holidays, {leaves.length} approved leaves
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {shifts.map((s) => (
              <div key={String(s.id)} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-slate-800 mr-2">{String(s.shift_date)}</span>
                  <span className="font-semibold text-slate-900">{String(s.employee_name)}</span>
                  <span className="text-slate-500 ml-2">{String(s.shift_type_name)} ({String(s.start_time)} - {String(s.end_time)})</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(s.status)} />
                  <button type="button" onClick={() => deleteShift(Number(s.id))} className="text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={!!dayModalDate} onClose={() => setDayModalDate(null)} title={dayModalDate ? `Day Details — ${dayModalDate}` : 'Day Details'} maxWidth="max-w-3xl">
        {dayModalDate && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500">{selectedDayShifts.length} shift(s), {selectedDayHolidays.length} holiday(s), {selectedDayLeaves.length} approved leave(s)</div>
              <button type="button" onClick={() => openAssignForDate(dayModalDate)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                <Plus className="w-3.5 h-3.5" /> Add Shift
              </button>
            </div>

            {selectedDayHolidays.length > 0 && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs">
                <div className="font-semibold text-emerald-900 mb-1">Holidays</div>
                {selectedDayHolidays.map((h) => <div key={`dh-${String(h.id)}`} className="text-emerald-800">★ {String(h.name)} ({String(h.holiday_type)})</div>)}
              </div>
            )}
            {selectedDayLeaves.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs">
                <div className="font-semibold text-amber-900 mb-1">Approved Leave</div>
                {selectedDayLeaves.map((l) => <div key={`dl-${String(l.id)}`} className="text-amber-800">{String(l.employee_name)} — {String(l.leave_type_name)}</div>)}
              </div>
            )}

            <div className="space-y-2">
              {selectedDayShifts.length === 0 ? (
                <div className="text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg p-4 text-center">No shifts assigned for this day.</div>
              ) : selectedDayShifts.map((s) => (
                <div key={String(s.id)} className="border border-slate-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: String(s.color || shiftStatusColor(String(s.status))) }} />
                      <span className="truncate">{String(s.employee_name)}</span>
                      <StatusBadge status={String(s.status)} />
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {String(s.shift_type_name)} · {String(s.start_time)}-{String(s.end_time)} · {String(s.department_name || 'No department')}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    <button type="button" onClick={() => openEditShift(s)} className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs inline-flex items-center gap-1"><Pencil className="w-3 h-3" /> Edit</button>
                    {String(s.status) !== 'completed' && <button type="button" onClick={() => updateShiftStatus(Number(s.id), 'completed')} className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs">Complete</button>}
                    {String(s.status) !== 'cancelled' && <button type="button" onClick={() => updateShiftStatus(Number(s.id), 'cancelled')} className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-200 text-xs">Cancel</button>}
                    {String(s.status) !== 'scheduled' && <button type="button" onClick={() => updateShiftStatus(Number(s.id), 'scheduled')} className="px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200 text-xs">Reopen</button>}
                    <button type="button" onClick={() => deleteShift(Number(s.id))} className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-xs inline-flex items-center gap-1"><Trash2 className="w-3 h-3" /> Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={editModal} onClose={() => setEditModal(false)} title="Edit Shift">
        <form onSubmit={handleEditShift} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Shift Type *</label>
              <select required value={editForm.shiftTypeId} onChange={(e) => setEditForm({ ...editForm, shiftTypeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                {shiftTypes.map((st) => <option key={st.id} value={st.id}>{st.name} ({st.start_time}-{st.end_time})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Date *</label>
              <input type="date" required value={editForm.shiftDate} onChange={(e) => setEditForm({ ...editForm, shiftDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" disabled={editForm.applyToSeries} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Start Time *</label>
              <input type="time" required value={editForm.startTime} onChange={(e) => setEditForm({ ...editForm, startTime: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Time *</label>
              <input type="time" required value={editForm.endTime} onChange={(e) => setEditForm({ ...editForm, endTime: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Break (minutes)</label>
              <input type="number" min={0} max={240} value={editForm.breakMinutes} onChange={(e) => setEditForm({ ...editForm, breakMinutes: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value as 'scheduled' | 'completed' | 'cancelled' })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <textarea rows={2} value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          {editForm.recurringRuleId && (
            <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              <input type="checkbox" checked={editForm.applyToSeries} onChange={(e) => setEditForm({ ...editForm, applyToSeries: e.target.checked })} />
              Apply to this and future shifts in this recurring series
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">Save Changes</button>
          </div>
        </form>
      </Modal>

      {/* Assign Shift Modal */}
      <Modal open={assignModal} onClose={() => setAssignModal(false)} title="Assign Shift">
        <form onSubmit={(e) => handleAssign(e, false)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">From Date *</label>
              <input type="date" required value={assignForm.startDate} onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">To Date *</label>
              <input type="date" required value={assignForm.endDate} onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Days</label>
            <div className="flex flex-wrap gap-1.5">
              {[['Mon',1],['Tue',2],['Wed',3],['Thu',4],['Fri',5],['Sat',6],['Sun',0]].map(([label, day]) => {
                const d = Number(day);
                const active = assignForm.daysOfWeek.includes(d);
                return (
                  <button
                    key={String(label)}
                    type="button"
                    onClick={() => setAssignForm((f) => ({ ...f, daysOfWeek: active ? f.daysOfWeek.filter((x) => x !== d) : [...f.daysOfWeek, d] }))}
                    className={`px-2.5 py-1 rounded-lg text-xs border ${active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Shift Type *</label>
            <select required value={assignForm.shiftTypeId} onChange={(e) => setAssignForm({ ...assignForm, shiftTypeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              {shiftTypes.map((st) => <option key={st.id} value={st.id}>{st.name} ({st.start_time} - {st.end_time})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Employee *</label>
            <select
              value={assignForm.employeeIds[0] ? String(assignForm.employeeIds[0]) : ''}
              onChange={(e) => setAssignForm({ ...assignForm, employeeIds: e.target.value ? [Number(e.target.value)] : [], departmentId: '' })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">Select employee</option>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.full_name} ({emp.employee_code})</option>)}
            </select>
          </div>
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer hover:text-slate-700">Bulk assign (optional)</summary>
            <div className="mt-2 space-y-2">
              <select value={assignForm.departmentId} onChange={(e) => setAssignForm({ ...assignForm, departmentId: e.target.value, employeeIds: [] })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="">No department bulk</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          </details>
          <div className="text-[11px] text-slate-500">Selected: {buildAssignDates().length} day(s)</div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Assign</button>
          </div>
        </form>
      </Modal>

      {/* Recurring Shift Modal */}
      <Modal open={recurringModal} onClose={() => setRecurringModal(false)} title="Create Recurring Shift Pattern">
        <form onSubmit={handleRecurring} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Schedule Name *</label>
            <input required value={recForm.name} onChange={(e) => setRecForm({ ...recForm, name: e.target.value })} placeholder="e.g. 2026 Engineering Weekday Rota" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Shift Type *</label>
              <select required value={recForm.shiftTypeId} onChange={(e) => setRecForm({ ...recForm, shiftTypeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                {shiftTypes.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Frequency</label>
              <select value={recForm.frequency} onChange={(e) => setRecForm({ ...recForm, frequency: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="fortnightly">Fortnightly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom Interval</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Start Date *</label>
              <input type="date" required value={recForm.startDate} onChange={(e) => setRecForm({ ...recForm, startDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Date *</label>
              <input type="date" required value={recForm.endDate} onChange={(e) => setRecForm({ ...recForm, endDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Department</label>
            <select value={recForm.departmentId} onChange={(e) => setRecForm({ ...recForm, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">Select individual employees below</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Employees</label>
            <select
              multiple
              size={4}
              value={recForm.employeeIds.map(String)}
              onChange={(e) => setRecForm({ ...recForm, employeeIds: Array.from(e.target.selectedOptions, (o) => Number(o.value)) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRecurringModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold">Generate Schedule</button>
          </div>
        </form>
      </Modal>

      {/* Custom Shift Type Modal */}
      <Modal open={typeModal} onClose={() => setTypeModal(false)} title="Create Shift Type">
        <form onSubmit={createShiftType} className="space-y-3">
          <input required placeholder="Shift Name" value={newTypeForm.name} onChange={(e) => setNewTypeForm({ ...newTypeForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-3 gap-2">
            <input type="time" required value={newTypeForm.startTime} onChange={(e) => setNewTypeForm({ ...newTypeForm, startTime: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="time" required value={newTypeForm.endTime} onChange={(e) => setNewTypeForm({ ...newTypeForm, endTime: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="number" min={0} value={newTypeForm.breakMinutes} onChange={(e) => setNewTypeForm({ ...newTypeForm, breakMinutes: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTypeModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Create</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
