import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, Edit3, ShieldAlert, Mail, FileText, Ban } from 'lucide-react';
import { apiFetch, formatDateTime, formatDurationMinutes, formatUkDate } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import {
  AlertBanner,
  LoadingSpinner,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/UI';
import { useAuth } from '../../context/AuthContext';

const TABS = [
  'Overview',
  'Profile',
  'Employment',
  'Attendance',
  'Login Activity',
  'Rota',
  'Timesheets',
  'Leave',
  'Tasks',
  'Documents',
  'Payslips',
  'Support',
  'Verification',
  'Timeline',
  'Activity History',
] as const;

type TabName = (typeof TABS)[number];

interface DetailPayload {
  employee: EmployeeRow & {
    last_login_at?: string | null;
    last_logout_at?: string | null;
    failed_login_attempts?: number;
  };
  employmentHistory: Array<Record<string, string | number>>;
  onboardingItems: Array<{ id: number; title: string; is_completed: number; completed_at: string | null; notes: string }>;
  attendance: Array<Record<string, string | number | null>>;
  loginActivity: Array<Record<string, string | number | null>>;
  shifts: Array<Record<string, string | number>>;
  leave: Array<Record<string, string | number>>;
  tasks: Array<Record<string, string | number>>;
  documents: Array<Record<string, string | number | null>>;
  payslips: Array<Record<string, string | number>>;
  supportTickets: Array<Record<string, string | number>>;
  activityHistory: Array<Record<string, string | number>>;
}

export function AdminEmployeeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, publicSettings } = useAuth();
  const [tab, setTab] = useState<TabName>('Overview');
  const [data, setData] = useState<DetailPayload | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editModal, setEditModal] = useState(false);
  const [resetModal, setResetModal] = useState(false);
  const [lifecycleModal, setLifecycleModal] = useState<{ open: boolean; action: string }>({ open: false, action: 'deactivate' });
  const [newPassword, setNewPassword] = useState('');
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [inviteBusy, setInviteBusy] = useState(false);
  const [preparedEmail, setPreparedEmail] = useState<{ to: string; subject: string; text: string } | null>(null);
  const [offerModal, setOfferModal] = useState(false);
  const [timeline, setTimeline] = useState<Array<{ date: string; type: string; title: string; detail: string }> | null>(null);
  const [offerForm, setOfferForm] = useState({ salaryGbp: '', salaryPeriod: 'year', hoursPerWeek: '37.5', workLocation: '', probationMonths: '3', noticePeriod: '1 month', annualLeaveDays: '20', additionalTerms: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [detailRes, deptRes] = await Promise.all([
        apiFetch<DetailPayload>(`/api/employees/${id}`),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
      ]);
      setData(detailRes);
      setDepartments(deptRes.departments);
      const e = detailRes.employee;
      setEditForm({
        fullName: e.full_name || '',
        email: e.email || '',
        phone: e.phone || '',
        address: e.address || '',
        emergencyContactName: e.emergency_contact_name || '',
        emergencyContactPhone: e.emergency_contact_phone || '',
        emergencyContactRelation: e.emergency_contact_relation || '',
        niNumber: e.ni_number || '',
        shareCode: e.share_code || '',
        passportNumber: e.passport_number || '',
        passportExpiryDate: e.passport_expiry_date || '',
        rightToWorkStatus: e.right_to_work_status || '',
        visaType: e.visa_type || '',
        visaExpiryDate: e.visa_expiry_date || '',
        departmentId: e.department_id ? String(e.department_id) : '',
        jobTitle: e.job_title || '',
        employmentType: e.employment_type || 'full_time',
        startDate: e.start_date || '',
        endDate: e.end_date || '',
        probationEndDate: e.probation_end_date || '',
        onboardingStatus: e.onboarding_status || 'pending',
        adminNotes: e.admin_notes || '',
        roleName: e.role_name || 'employee',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load employee details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  useEffect(() => {
    if (tab !== 'Timeline' || timeline !== null) return;
    apiFetch<{ events: Array<{ date: string; type: string; title: string; detail: string }> }>(`/api/employees/${id}/timeline`)
      .then((res) => setTimeline(res.events))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load timeline'));
  }, [tab, id, timeline]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/api/employees/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editForm,
          departmentId: editForm.departmentId ? Number(editForm.departmentId) : null,
          endDate: editForm.endDate || null,
          probationEndDate: editForm.probationEndDate || null,
          passportExpiryDate: editForm.passportExpiryDate || null,
          visaExpiryDate: editForm.visaExpiryDate || null,
        }),
      });
      setEditModal(false);
      setSuccess('Employee record updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/api/employees/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword, mustChangePassword: true }),
      });
      setResetModal(false);
      setNewPassword('');
      setSuccess('Password reset and existing sessions invalidated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    }
  };

  const handleLifecycle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/api/employees/${id}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({ action: lifecycleModal.action, reason: lifecycleReason }),
      });
      setLifecycleModal({ open: false, action: 'deactivate' });
      setLifecycleReason('');
      setSuccess(`Lifecycle action (${lifecycleModal.action}) completed.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lifecycle action failed');
    }
  };


  const handleSendInvite = async () => {
    setInviteBusy(true); setError(null); setSuccess(null); setPreparedEmail(null);
    try {
      const res = await apiFetch<{ sent: boolean; reason: string | null; prepared: { to: string; subject: string; text: string } | null; to: string }>(
        `/api/employees/${id}/send-login-details`, { method: 'POST', body: JSON.stringify({}) }
      );
      if (res.sent) {
        setSuccess(`Invite link emailed to ${res.to}. It expires in 72 hours and can be used once.`);
      } else if (res.prepared) {
        setPreparedEmail(res.prepared);
        setSuccess('Email is not configured on the server yet, so here is the prepared invite email to copy and send.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send invite');
    } finally { setInviteBusy(false); }
  };

  const handleRevokeInvites = async () => {
    if (!window.confirm('Revoke any outstanding invite/reset links for this employee?')) return;
    try {
      const res = await apiFetch<{ revoked: number }>(`/api/employees/${id}/revoke-invites`, { method: 'POST', body: JSON.stringify({}) });
      setSuccess(res.revoked > 0 ? `Revoked ${res.revoked} outstanding link(s).` : 'No outstanding invite links to revoke.');
      setPreparedEmail(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invites');
    }
  };

  const handleOfferLetter = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      const res = await fetch(`/api/employees/${id}/offer-letter`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salaryGbp: offerForm.salaryGbp ? Number(offerForm.salaryGbp) : null,
          salaryPeriod: offerForm.salaryPeriod,
          hoursPerWeek: offerForm.hoursPerWeek ? Number(offerForm.hoursPerWeek) : null,
          workLocation: offerForm.workLocation,
          probationMonths: offerForm.probationMonths ? Number(offerForm.probationMonths) : null,
          noticePeriod: offerForm.noticePeriod,
          annualLeaveDays: offerForm.annualLeaveDays ? Number(offerForm.annualLeaveDays) : null,
          additionalTerms: offerForm.additionalTerms,
          saveToDocuments: true,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Offer letter generation failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Offer-Letter-${data?.employee.employee_code || id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setOfferModal(false);
      setSuccess('Offer letter generated, downloaded, and saved to this employee\'s documents.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offer letter generation failed');
    }
  };

  const toggleOnboarding = async (itemId: number, currentVal: number) => {
    try {
      await apiFetch(`/api/employees/${id}/onboarding/${itemId}`, {
        method: 'PUT',
        body: JSON.stringify({ isCompleted: currentVal === 0 }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update checklist');
    }
  };

  if (loading && !data) return <LoadingSpinner />;
  if (!data) return <AlertBanner type="error" message={error || 'Employee not found'} />;

  const { employee } = data;
  const tz = publicSettings.timezone;

  return (
    <div>
      <button
        type="button"
        onClick={() => navigate('/people')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-3"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Employees
      </button>

      <PageHeader
        title={`${employee.full_name} (${employee.employee_code})`}
        subtitle={`${employee.job_title || 'No Title'} • ${employee.department_name || 'No Department'}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEditModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-50"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit Details
            </button>
            {employee.user_id && (
              <button
                type="button"
                onClick={() => setResetModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-50"
              >
                <KeyRound className="w-3.5 h-3.5" /> Reset Password
              </button>
            )}
            {(user?.roleName === 'admin' || user?.roleName === 'owner') && employee.user_id && (
              <>
                <button type="button" onClick={handleSendInvite} disabled={inviteBusy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg btn-brand text-xs font-semibold disabled:opacity-60">
                  <Mail className="w-3.5 h-3.5" /> {inviteBusy ? 'Sending…' : 'Email Invite Link'}
                </button>
                <button type="button" onClick={handleRevokeInvites} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-rose-50 hover:text-rose-700">
                  <Ban className="w-3.5 h-3.5" /> Revoke Links
                </button>
              </>
            )}
            {(user?.roleName === 'admin' || user?.roleName === 'owner') && (
              <button type="button" onClick={() => setOfferModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-50">
                <FileText className="w-3.5 h-3.5" /> Offer Letter
              </button>
            )}
            <select
              defaultValue=""
              aria-label="Lifecycle action"
              onChange={(e) => {
                if (e.target.value) {
                  setLifecycleModal({ open: true, action: e.target.value });
                  e.target.value = '';
                }
              }}
              className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
            >
              <option value="" disabled>Lifecycle Action...</option>
              <option value="activate">Activate Account</option>
              <option value="deactivate">Deactivate Account</option>
              <option value="suspend">Suspend Access</option>
              <option value="terminate">Record Termination</option>
              <option value="archive">Archive Record</option>
              <option value="rehire">Rehire Employee</option>
            </select>
          </div>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      {preparedEmail && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm">
          <div className="font-semibold text-amber-900 mb-1">Prepared invite email (copy and send)</div>
          <div className="text-xs text-amber-800 mb-2">To: {preparedEmail.to} • Subject: {preparedEmail.subject}</div>
          <textarea readOnly rows={10} value={preparedEmail.text} aria-label="Prepared invite email" className="w-full px-3 py-2 border border-amber-200 rounded-lg text-xs bg-white" onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => { navigator.clipboard?.writeText(preparedEmail.text); setSuccess('Invite email copied to clipboard.'); }} className="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">Copy email</button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex overflow-x-auto gap-1 border-b border-slate-200 mb-5 pb-px">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition ${
              tab === t
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="card p-5 shadow-xs">
        {tab === 'Overview' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
            <div className="space-y-2.5">
              <h3 className="font-semibold text-slate-900">Status Summary</h3>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Employment Status</span>
                <StatusBadge status={employee.employment_status} />
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Onboarding Status</span>
                <StatusBadge status={employee.onboarding_status} />
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Verification Status</span>
                <StatusBadge status={employee.verification_status} />
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Last Login</span>
                <span>{formatDateTime(employee.last_login_at, tz)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Start Date</span>
                <span>{employee.start_date}</span>
              </div>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-2">Onboarding Checklist</h3>
              <div className="space-y-1.5">
                {data.onboardingItems.map((item) => (
                  <label key={item.id} className="flex items-center gap-2.5 text-xs py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.is_completed === 1}
                      onChange={() => toggleOnboarding(item.id, item.is_completed)}
                    />
                    <span className={item.is_completed ? 'line-through text-slate-400' : 'text-slate-800'}>
                      {item.title}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'Profile' && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><span className="text-xs text-slate-500 block">Full Name</span>{employee.full_name}</div>
              <div><span className="text-xs text-slate-500 block">Email</span>{employee.email}</div>
              <div><span className="text-xs text-slate-500 block">Phone</span>{employee.phone || '—'}</div>
              <div><span className="text-xs text-slate-500 block">Address</span>{employee.address || '—'}</div>
              <div><span className="text-xs text-slate-500 block">Emergency Contact</span>{employee.emergency_contact_name || '—'} ({employee.emergency_contact_relation || '—'})</div>
              <div><span className="text-xs text-slate-500 block">Emergency Phone</span>{employee.emergency_contact_phone || '—'}</div>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <h4 className="font-semibold text-slate-900 mb-3">Right to Work / Compliance</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><span className="text-xs text-slate-500 block">NI Number</span>{employee.ni_number || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Share Code</span>{employee.share_code || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Passport Number</span>{employee.passport_number || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Passport Expiry</span>{employee.passport_expiry_date || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Right to Work Status</span>{employee.right_to_work_status || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Visa Type</span>{employee.visa_type || '—'}</div>
                <div><span className="text-xs text-slate-500 block">Visa Expiry</span>{employee.visa_expiry_date || '—'}</div>
              </div>
            </div>
          </div>
        )}

        {tab === 'Employment' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm pb-4 border-b border-slate-100">
              <div><span className="text-xs text-slate-500 block">Department</span>{employee.department_name || '—'}</div>
              <div><span className="text-xs text-slate-500 block">Job Title</span>{employee.job_title || '—'}</div>
              <div><span className="text-xs text-slate-500 block">Manager</span>{employee.manager_name || '—'}</div>
              <div><span className="text-xs text-slate-500 block">Employment Type</span>{employee.employment_type.replace('_', ' ')}</div>
              <div><span className="text-xs text-slate-500 block">Start Date</span>{employee.start_date}</div>
              <div><span className="text-xs text-slate-500 block">End Date</span>{employee.end_date || '—'}</div>
            </div>
            <h4 className="text-xs font-semibold uppercase text-slate-500">Employment History</h4>
            <div className="divide-y divide-slate-100 text-xs">
              {data.employmentHistory.map((h) => (
                <div key={String(h.id)} className="py-2 flex justify-between">
                  <div>
                    <StatusBadge status={String(h.event_type)} /> <span className="ml-2">{String(h.details)}</span>
                  </div>
                  <span className="text-slate-500">{String(h.effective_date)} • {String(h.actor_name)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {(tab === 'Attendance' || tab === 'Timesheets') && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Clock In</th>
                  <th className="px-3 py-2">Clock Out</th>
                  <th className="px-3 py-2">Break</th>
                  <th className="px-3 py-2">Work Hours</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.attendance.map((a) => (
                  <tr key={String(a.id)}>
                    <td className="px-3 py-2 font-medium">{String(a.attendance_date)}</td>
                    <td className="px-3 py-2">{formatDateTime(a.clock_in_at as string, tz)}</td>
                    <td className="px-3 py-2">{formatDateTime(a.clock_out_at as string, tz)}</td>
                    <td className="px-3 py-2">{formatDurationMinutes(Number(a.total_break_minutes))}</td>
                    <td className="px-3 py-2 font-medium">{formatDurationMinutes(Number(a.total_work_minutes))}</td>
                    <td className="px-3 py-2">{String(a.record_source)}</td>
                    <td className="px-3 py-2"><StatusBadge status={String(a.status)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'Login Activity' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Event</th>
                  <th className="px-3 py-2">Device</th>
                  <th className="px-3 py-2">IP</th>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.loginActivity.map((l) => (
                  <tr key={String(l.id)}>
                    <td className="px-3 py-2"><StatusBadge status={String(l.event_type)} /></td>
                    <td className="px-3 py-2">{String(l.device_info || '—')}</td>
                    <td className="px-3 py-2">{String(l.ip_address || '—')}</td>
                    <td className="px-3 py-2">{formatDateTime(String(l.created_at), tz)}</td>
                    <td className="px-3 py-2">{l.duration_seconds ? `${l.duration_seconds}s` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'Rota' && (
          <div className="divide-y divide-slate-100 text-xs">
            {data.shifts.length === 0 ? <p className="text-slate-500">No shifts assigned.</p> : data.shifts.map((s) => (
              <div key={String(s.id)} className="py-2 flex justify-between">
                <span><strong>{String(s.shift_date)}</strong> — {String(s.shift_type_name)} ({String(s.start_time)} - {String(s.end_time)})</span>
                <StatusBadge status={String(s.status)} />
              </div>
            ))}
          </div>
        )}

        {tab === 'Leave' && (
          <div className="divide-y divide-slate-100 text-xs">
            {data.leave.length === 0 ? <p className="text-slate-500">No leave requests.</p> : data.leave.map((l) => (
              <div key={String(l.id)} className="py-2 flex justify-between">
                <span><strong>{String(l.leave_type_name)}</strong> ({String(l.start_date)} to {String(l.end_date)} • {String(l.total_days)}d)</span>
                <StatusBadge status={String(l.status)} />
              </div>
            ))}
          </div>
        )}

        {tab === 'Tasks' && (
          <div className="divide-y divide-slate-100 text-xs">
            {data.tasks.length === 0 ? <p className="text-slate-500">No tasks assigned.</p> : data.tasks.map((t) => (
              <div key={String(t.id)} className="py-2 flex justify-between">
                <span><strong>{String(t.title)}</strong> (Due: {String(t.due_date || '—')})</span>
                <StatusBadge status={String(t.status)} />
              </div>
            ))}
          </div>
        )}

        {tab === 'Timesheets' && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-500">Timesheet imports are managed in Admin &gt; Timesheets. Recent attendance records below reflect imported/recorded time.</p>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Clock In</th><th className="px-3 py-2">Clock Out</th><th className="px-3 py-2">Work</th><th className="px-3 py-2">Source</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{data.attendance.slice(0,20).map((a) => (<tr key={String(a.id)}><td className="px-3 py-2">{String(a.attendance_date)}</td><td className="px-3 py-2">{formatDateTime(a.clock_in_at as string, tz)}</td><td className="px-3 py-2">{formatDateTime(a.clock_out_at as string, tz)}</td><td className="px-3 py-2">{formatDurationMinutes(Number(a.total_work_minutes))}</td><td className="px-3 py-2">{String(a.record_source)}</td></tr>))}</tbody>
              </table>
            </div>
          </div>
        )}

        {(tab === 'Documents' || tab === 'Verification') && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <a href={`/documents`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-medium hover:bg-slate-50 cursor-pointer">Open Document Vault</a>
            </div>
            <div className="divide-y divide-slate-100">
              {data.documents.length === 0 ? <p className="text-slate-500">No documents.</p> : data.documents.map((d) => (
                <div key={String(d.id)} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{String(d.title)}</div>
                    <div className="text-slate-500">{String(d.scope)} • {String(d.category_name || 'General')} • {String(d.original_filename)}{d.verified_at ? ` • Verified ${formatDateTime(d.verified_at as string, tz)}` : ''}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={String(d.verification_status)} />
                    <a href={`/api/documents/${d.id}/download`} className="text-blue-600 font-medium hover:underline">Download</a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'Payslips' && (
          <div className="space-y-3 text-xs">
            <div><a href="/payslips" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-medium hover:bg-slate-50 cursor-pointer">Open Payslips Admin</a></div>
            <div className="divide-y divide-slate-100">
              {data.payslips.length === 0 ? <p className="text-slate-500">No payslips.</p> : data.payslips.map((p) => (
                <div key={String(p.id)} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{String(p.title)} ({String(p.pay_month)}/{String(p.pay_year)})</div>
                    <div className="text-slate-500">{String(p.original_filename || '')}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={String(p.status || p.delivery_status)} />
                    <StatusBadge status={String(p.delivery_status)} />
                    <a href={`/api/payslips/${p.id}/download`} className="text-blue-600 font-medium hover:underline">Download</a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'Support' && (
          <div className="divide-y divide-slate-100 text-xs">
            {data.supportTickets.length === 0 ? <p className="text-slate-500">No support tickets.</p> : data.supportTickets.map((t) => (
              <div key={String(t.id)} className="py-2 flex justify-between">
                <span><strong>{String(t.ticket_number)}</strong>: {String(t.subject)}</span>
                <StatusBadge status={String(t.status)} />
              </div>
            ))}
          </div>
        )}

        {tab === 'Timeline' && (
          timeline === null ? <p className="text-xs text-slate-500">Loading timeline…</p> :
          timeline.length === 0 ? <p className="text-xs text-slate-500">No timeline events yet.</p> : (
            <ol className="relative border-l border-slate-200 ml-2 space-y-4">
              {timeline.map((ev, i) => (
                <li key={`${ev.date}-${ev.type}-${i}`} className="ml-4">
                  <span className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full bg-blue-500 border-2 border-white" aria-hidden="true" />
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {formatUkDate(ev.date)} • {ev.type}
                  </div>
                  <div className="text-sm font-medium text-slate-900 capitalize">{ev.title}</div>
                  {ev.detail && <div className="text-xs text-slate-500">{ev.detail}</div>}
                </li>
              ))}
            </ol>
          )
        )}

        {tab === 'Activity History' && (
          <div className="divide-y divide-slate-100 text-xs">
            {data.activityHistory.map((a) => (
              <div key={String(a.id)} className="py-2 flex justify-between gap-2">
                <div><strong>{String(a.action)}</strong> — {String(a.details)}</div>
                <span className="text-slate-400 shrink-0">{formatDateTime(String(a.created_at), tz)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <Modal open={editModal} onClose={() => setEditModal(false)} title="Edit Employee Record" maxWidth="max-w-2xl">
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input value={editForm.fullName || ''} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <input type="email" value={editForm.email || ''} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input value={editForm.phone || ''} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Department</label>
              <select value={editForm.departmentId || ''} onChange={(e) => setEditForm({ ...editForm, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="">None</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Job Title</label>
              <input value={editForm.jobTitle || ''} onChange={(e) => setEditForm({ ...editForm, jobTitle: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Onboarding Status</label>
              <select value={editForm.onboardingStatus || 'pending'} onChange={(e) => setEditForm({ ...editForm, onboardingStatus: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="on_hold">On Hold</option>
              </select>
            </div>
            {(user?.roleName === 'admin' || user?.roleName === 'owner') && (
              <div>
                <label className="block text-xs font-medium mb-1">Access Role</label>
                <select value={editForm.roleName || 'employee'} onChange={(e) => setEditForm({ ...editForm, roleName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="employee">Employee</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            )}
          </div>
          <div className="border-t border-slate-200 pt-3">
            <h4 className="text-xs font-semibold text-slate-900 mb-2">Right to Work / Compliance</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="block text-xs font-medium mb-1">NI Number</label><input value={editForm.niNumber || ''} onChange={(e) => setEditForm({ ...editForm, niNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Share Code</label><input value={editForm.shareCode || ''} onChange={(e) => setEditForm({ ...editForm, shareCode: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Passport Number</label><input value={editForm.passportNumber || ''} onChange={(e) => setEditForm({ ...editForm, passportNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Passport Expiry</label><input type="date" value={editForm.passportExpiryDate || ''} onChange={(e) => setEditForm({ ...editForm, passportExpiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Right to Work Status</label><input value={editForm.rightToWorkStatus || ''} onChange={(e) => setEditForm({ ...editForm, rightToWorkStatus: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Visa Type</label><input value={editForm.visaType || ''} onChange={(e) => setEditForm({ ...editForm, visaType: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Visa Expiry</label><input type="date" value={editForm.visaExpiryDate || ''} onChange={(e) => setEditForm({ ...editForm, visaExpiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label className="block text-xs font-medium mb-1">Probation End Date</label><input type="date" value={editForm.probationEndDate || ''} onChange={(e) => setEditForm({ ...editForm, probationEndDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Admin Notes (internal only)</label>
            <textarea rows={2} value={editForm.adminNotes || ''} onChange={(e) => setEditForm({ ...editForm, adminNotes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Changes</button>
          </div>
        </form>
      </Modal>

      {/* Password Reset Modal */}
      <Modal open={resetModal} onClose={() => setResetModal(false)} title="Admin Password Reset">
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-xs text-slate-600">Assign a new temporary password. All active sessions for this employee will be terminated immediately.</p>
          <input type="password" required minLength={8} placeholder="New password (min 8 characters)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Reset Password</button>
          </div>
        </form>
      </Modal>


      <Modal open={offerModal} onClose={() => setOfferModal(false)} title="Generate Offer Letter (PDF)" maxWidth="max-w-2xl">
        <form onSubmit={handleOfferLetter} className="space-y-3">
          <p className="text-xs text-slate-500">
            Creates a branded offer-letter PDF in GBP, downloads it, and saves a copy to this employee's
            documents under Employment Contract. It is a summary of terms — issue your full contract separately.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div><label className="block text-xs font-medium mb-1">Salary (£)</label>
              <input type="number" min={0} step="0.01" value={offerForm.salaryGbp} onChange={(e) => setOfferForm({ ...offerForm, salaryGbp: e.target.value })} placeholder="e.g. 32000" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label className="block text-xs font-medium mb-1">Salary period</label>
              <select value={offerForm.salaryPeriod} onChange={(e) => setOfferForm({ ...offerForm, salaryPeriod: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="year">Per year</option><option value="month">Per month</option><option value="hour">Per hour</option>
              </select></div>
            <div><label className="block text-xs font-medium mb-1">Hours per week</label>
              <input type="number" min={0} step="0.5" value={offerForm.hoursPerWeek} onChange={(e) => setOfferForm({ ...offerForm, hoursPerWeek: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label className="block text-xs font-medium mb-1">Place of work</label>
              <input value={offerForm.workLocation} onChange={(e) => setOfferForm({ ...offerForm, workLocation: e.target.value })} placeholder="e.g. London office / Hybrid" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label className="block text-xs font-medium mb-1">Probation (months)</label>
              <input type="number" min={0} max={24} value={offerForm.probationMonths} onChange={(e) => setOfferForm({ ...offerForm, probationMonths: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label className="block text-xs font-medium mb-1">Notice period</label>
              <input value={offerForm.noticePeriod} onChange={(e) => setOfferForm({ ...offerForm, noticePeriod: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label className="block text-xs font-medium mb-1">Annual leave days (+ bank holidays)</label>
              <input type="number" min={0} max={60} value={offerForm.annualLeaveDays} onChange={(e) => setOfferForm({ ...offerForm, annualLeaveDays: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
          </div>
          <div><label className="block text-xs font-medium mb-1">Additional terms (optional)</label>
            <textarea rows={3} value={offerForm.additionalTerms} onChange={(e) => setOfferForm({ ...offerForm, additionalTerms: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOfferModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg btn-brand text-sm font-semibold">Generate PDF</button>
          </div>
        </form>
      </Modal>

      {/* Lifecycle Modal */}
      <Modal open={lifecycleModal.open} onClose={() => setLifecycleModal({ ...lifecycleModal, open: false })} title={`Confirm: ${lifecycleModal.action.toUpperCase()}`}>
        <form onSubmit={handleLifecycle} className="space-y-4">
          <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>This action updates employment status, login access, employment history, and audit logs without deleting records.</span>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Reason (required for Audit Log)</label>
            <textarea required rows={3} value={lifecycleReason} onChange={(e) => setLifecycleReason(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setLifecycleModal({ ...lifecycleModal, open: false })} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold capitalize">Confirm {lifecycleModal.action}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
