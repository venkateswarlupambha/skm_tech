import React, { useEffect, useState } from 'react';
import { Check, X, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { EmployeeRow } from '../../types';
import { AlertBanner, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function AdminLeavePage() {
  const [requests, setRequests] = useState<Array<Record<string, unknown>>>([]);
  const [holidays, setHolidays] = useState<Array<Record<string, unknown>>>([]);
  const [leaveTypes, setLeaveTypes] = useState<Array<{ id: number; name: string; default_annual_allowance: number }>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [tab, setTab] = useState<'requests' | 'holidays' | 'types'>('requests');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [leaveModal, setLeaveModal] = useState(false);
  const [holidayModal, setHolidayModal] = useState(false);
  const [typeModal, setTypeModal] = useState(false);

  const [leaveForm, setLeaveForm] = useState({ employeeId: '', leaveTypeId: '', startDate: '', endDate: '', reason: '', status: 'approved' });
  const [holidayForm, setHolidayForm] = useState({ name: '', holidayDate: '', holidayType: 'company', employeeId: '', description: '' });
  const [typeForm, setTypeForm] = useState({ name: '', code: '', defaultAnnualAllowance: 15, isPaid: true });

  const load = async () => {
    setLoading(true);
    try {
      const [lr, hr, tr, er] = await Promise.all([
        apiFetch<{ requests: Array<Record<string, unknown>> }>('/api/leave'),
        apiFetch<{ holidays: Array<Record<string, unknown>> }>('/api/leave/holidays'),
        apiFetch<{ leaveTypes: Array<{ id: number; name: string; default_annual_allowance: number }> }>('/api/leave/types'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
      ]);
      setRequests(lr.requests);
      setHolidays(hr.holidays);
      setLeaveTypes(tr.leaveTypes);
      setEmployees(er.employees);
      if (!leaveForm.leaveTypeId && tr.leaveTypes[0]) {
        setLeaveForm((f) => ({ ...f, leaveTypeId: String(tr.leaveTypes[0].id) }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leave data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const reviewLeave = async (id: number, decision: 'approved' | 'rejected') => {
    await apiFetch(`/api/leave/${id}/review`, { method: 'POST', body: JSON.stringify({ decision }) });
    setSuccess(`Leave request ${decision}.`);
    await load();
  };

  const createLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/leave', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: Number(leaveForm.employeeId),
          leaveTypeId: Number(leaveForm.leaveTypeId),
          startDate: leaveForm.startDate,
          endDate: leaveForm.endDate,
          reason: leaveForm.reason,
          status: leaveForm.status,
        }),
      });
      setLeaveModal(false);
      setSuccess('Leave record created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create leave');
    }
  };

  const createHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/leave/holidays', {
        method: 'POST',
        body: JSON.stringify({
          ...holidayForm,
          employeeId: holidayForm.employeeId ? Number(holidayForm.employeeId) : null,
        }),
      });
      setHolidayModal(false);
      setHolidayForm({ name: '', holidayDate: '', holidayType: 'company', employeeId: '', description: '' });
      setSuccess('Holiday added.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add holiday');
    }
  };

  const createType = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/leave/types', { method: 'POST', body: JSON.stringify(typeForm) });
      setTypeModal(false);
      setTypeForm({ name: '', code: '', defaultAnnualAllowance: 15, isPaid: true });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add leave type');
    }
  };

  return (
    <div>
      <PageHeader
        title="Leave & Holidays"
        subtitle="Approve employee leave requests, manage holidays, and configure leave types"
        actions={
          <div className="flex gap-2">
            <button type="button" onClick={() => setHolidayModal(true)} className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">+ Holiday</button>
            <button type="button" onClick={() => setTypeModal(true)} className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">+ Leave Type</button>
            <button type="button" onClick={() => setLeaveModal(true)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Create Leave
            </button>
          </div>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="flex gap-2 border-b border-slate-200 mb-4">
        {[
          { id: 'requests', label: `Leave Requests (${requests.length})` },
          { id: 'holidays', label: `Holidays (${holidays.length})` },
          { id: 'types', label: `Leave Types (${leaveTypes.length})` },
        ].map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id as typeof tab)} className={`px-3 py-2 text-xs font-medium border-b-2 ${tab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-600'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          {tab === 'requests' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Dates & Days</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map((r) => (
                    <tr key={String(r.id)}>
                      <td className="px-4 py-3 font-semibold">{String(r.employee_name)}</td>
                      <td className="px-4 py-3">{String(r.leave_type_name)}</td>
                      <td className="px-4 py-3">{String(r.start_date)} → {String(r.end_date)} ({String(r.total_days)}d)</td>
                      <td className="px-4 py-3 text-slate-600">{String(r.reason)}</td>
                      <td className="px-4 py-3"><StatusBadge status={String(r.status)} /></td>
                      <td className="px-4 py-3 text-right space-x-1">
                        {r.status === 'pending' && (
                          <>
                            <button type="button" onClick={() => reviewLeave(Number(r.id), 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"><Check className="w-3 h-3" /> Approve</button>
                            <button type="button" onClick={() => reviewLeave(Number(r.id), 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white"><X className="w-3 h-3" /> Reject</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'holidays' && (
            <div className="divide-y divide-slate-100 p-4 text-xs">
              {holidays.map((h) => (
                <div key={String(h.id)} className="py-2.5 flex items-center justify-between">
                  <div>
                    <strong className="text-slate-900">{String(h.name)}</strong> — <span className="font-mono">{String(h.holiday_date)}</span>
                    <span className="ml-2 text-slate-500 capitalize">({String(h.holiday_type)} {h.employee_name ? `• ${String(h.employee_name)}` : ''})</span>
                  </div>
                  <button type="button" onClick={async () => { await apiFetch(`/api/leave/holidays/${h.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'types' && (
            <div className="divide-y divide-slate-100 p-4 text-xs">
              {leaveTypes.map((lt) => (
                <div key={lt.id} className="py-2.5 flex justify-between">
                  <strong>{lt.name}</strong>
                  <span>Default Annual Allowance: {lt.default_annual_allowance} days</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title="Create Leave Record">
        <form onSubmit={createLeave} className="space-y-3">
          <select required value={leaveForm.employeeId} onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Select Employee</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
          <select required value={leaveForm.leaveTypeId} onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            {leaveTypes.map((lt) => <option key={lt.id} value={lt.id}>{lt.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" required value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="date" required value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <input placeholder="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setLeaveModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save</button>
          </div>
        </form>
      </Modal>

      <Modal open={holidayModal} onClose={() => setHolidayModal(false)} title="Add Holiday">
        <form onSubmit={createHoliday} className="space-y-3">
          <input required placeholder="Holiday Name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <input type="date" required value={holidayForm.holidayDate} onChange={(e) => setHolidayForm({ ...holidayForm, holidayDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <select value={holidayForm.holidayType} onChange={(e) => setHolidayForm({ ...holidayForm, holidayType: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="company">Company Holiday</option>
              <option value="public">Public Holiday</option>
              <option value="employee">Employee-Specific</option>
            </select>
          </div>
          {holidayForm.holidayType === 'employee' && (
            <select value={holidayForm.employeeId} onChange={(e) => setHolidayForm({ ...holidayForm, employeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">Select Employee</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
            </select>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setHolidayModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Add Holiday</button>
          </div>
        </form>
      </Modal>

      <Modal open={typeModal} onClose={() => setTypeModal(false)} title="Add Leave Type">
        <form onSubmit={createType} className="space-y-3">
          <input required placeholder="Leave Type Name" value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input required placeholder="Code (e.g. STUDY)" value={typeForm.code} onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="number" min={0} value={typeForm.defaultAnnualAllowance} onChange={(e) => setTypeForm({ ...typeForm, defaultAnnualAllowance: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTypeModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Add</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
