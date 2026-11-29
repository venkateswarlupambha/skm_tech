import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, KeyRound, Plus, Search } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import {
  AlertBanner,
  EmptyState,
  LoadingSpinner,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/UI';

export function AdminEmployeesPage() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showAdd, setShowAdd] = useState(searchParams.get('action') === 'add');
  const [resetTarget, setResetTarget] = useState<EmployeeRow | null>(null);
  const [resetForm, setResetForm] = useState({ newPassword: '', mustChangePassword: true });
  const [resetting, setResetting] = useState(false);
  const navigate = useNavigate();

  // Add/Hire form state
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    employeeCode: '',
    phone: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
    departmentId: '',
    jobTitle: '',
    managerEmployeeId: '',
    employmentType: 'full_time',
    startDate: new Date().toISOString().slice(0, 10),
    onboardingStatus: 'pending',
    createAccount: true,
    username: '',
    password: '',
    roleName: 'employee',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptFilter !== 'all') qs.set('departmentId', deptFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const [empRes, deptRes] = await Promise.all([
        apiFetch<{ employees: EmployeeRow[] }>(`/api/employees?${qs.toString()}`),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
      ]);
      setEmployees(empRes.employees);
      setDepartments(deptRes.departments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load employees');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [deptFilter, statusFilter]);

  useEffect(() => {
    const q = searchParams.get('q') || '';
    setSearch(q);
  }, [searchParams]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/employees', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          employeeCode: form.employeeCode.trim() || undefined,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          managerEmployeeId: form.managerEmployeeId ? Number(form.managerEmployeeId) : null,
        }),
      });
      setShowAdd(false);
      setSearchParams({});
      setSuccess(`Employee ${form.fullName} added successfully.`);
      setForm({
        fullName: '',
        email: '',
        employeeCode: '',
        phone: '',
        address: '',
        emergencyContactName: '',
        emergencyContactPhone: '',
        emergencyContactRelation: '',
        departmentId: '',
        jobTitle: '',
        managerEmployeeId: '',
        employmentType: 'full_time',
        startDate: new Date().toISOString().slice(0, 10),
        onboardingStatus: 'pending',
        createAccount: true,
        username: '',
        password: '',
        roleName: 'employee',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create employee');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    setError(null);
    try {
      await apiFetch(`/api/employees/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify(resetForm),
      });
      setSuccess(`Password reset for ${resetTarget.full_name}.`);
      setResetTarget(null);
      setResetForm({ newPassword: '', mustChangePassword: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Manage employee directory, accounts, employment status, and records"
        actions={
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add / Hire Employee
          </button>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by name, code, email, job title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="all">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="suspended">Suspended</option>
          <option value="terminated">Terminated</option>
          <option value="archived">Archived</option>
        </select>
        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
        >
          Search
        </button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : employees.length === 0 ? (
        <EmptyState title="No employees found" description="Try adjusting filters or add your first employee." />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Department & Title</th>
                  <th className="px-4 py-3">Role / Account</th>
                  <th className="px-4 py-3">Employment</th>
                  <th className="px-4 py-3">Onboarding</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{emp.full_name}</div>
                      <div className="text-xs text-slate-500">{emp.employee_code} • {emp.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">{emp.department_name || '—'}</div>
                      <div className="text-xs text-slate-500">{emp.job_title || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-slate-700">{emp.role_display_name || 'No account'}</div>
                      {emp.username && <div className="text-xs text-slate-500">@{emp.username}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={emp.employment_status} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={emp.onboarding_status} />
                      {emp.onboarding_total ? (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {emp.onboarding_done}/{emp.onboarding_total} tasks
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={emp.verification_status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {emp.user_id && (
                          <button
                            type="button"
                            onClick={() => { setResetTarget(emp); setResetForm({ newPassword: '', mustChangePassword: true }); }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-medium cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Reset Password
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/admin/employees/${emp.id}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 text-xs font-medium cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Open
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Hire Employee Modal */}
      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Hire / Add New Employee" maxWidth="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Employee ID (auto if blank)</label>
              <input
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                placeholder="e.g. SKM-0002"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Title</label>
              <input
                value={form.jobTitle}
                onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Employment Type</label>
              <select
                value={form.employmentType}
                onChange={(e) => setForm({ ...form, employmentType: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="full_time">Full Time</option>
                <option value="part_time">Part Time</option>
                <option value="contract">Contract</option>
                <option value="intern">Intern</option>
                <option value="temporary">Temporary</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Manager</label>
              <select
                value={form.managerEmployeeId}
                onChange={(e) => setForm({ ...form, managerEmployeeId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">No Manager</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Onboarding Status</label>
              <select
                value={form.onboardingStatus}
                onChange={(e) => setForm({ ...form, onboardingStatus: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="on_hold">On Hold</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-800 mb-3">
              <input
                type="checkbox"
                checked={form.createAccount}
                onChange={(e) => setForm({ ...form, createAccount: e.target.checked })}
              />
              Create Portal Login Credentials Now
            </label>
            {form.createAccount && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Username *</label>
                  <input
                    required
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Initial Password (min 8) *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Access Role *</label>
                  <select
                    value={form.roleName}
                    onChange={(e) => setForm({ ...form, roleName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="employee">Employee</option>
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                   
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              Create Employee
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={!!resetTarget} onClose={() => setResetTarget(null)} title="Reset Employee Password">
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-sm text-slate-600">
            Set a new password for <span className="font-semibold text-slate-900">{resetTarget?.full_name}</span> ({resetTarget?.employee_code}). Active sessions will be terminated.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 8) *</label>
            <input
              type="password"
              required
              minLength={8}
              value={resetForm.newPassword}
              onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={resetForm.mustChangePassword}
              onChange={(e) => setResetForm({ ...resetForm, mustChangePassword: e.target.checked })}
            />
            Require password change on next login
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" disabled={resetting} className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer">
              {resetting ? 'Resetting...' : 'Reset Password'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
