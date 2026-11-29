import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { EmployeeRow } from '../../types';
import { AlertBanner, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeProfilePage() {
  const [emp, setEmp] = useState<EmployeeRow | null>(null);
  const [allowNameEdit, setAllowNameEdit] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ employee: EmployeeRow; allowNameEdit: boolean }>('/api/employees/me/profile');
      setEmp(res.employee);
      setAllowNameEdit(res.allowNameEdit);
      setForm({
        fullName: res.employee.full_name || '',
        phone: res.employee.phone || '',
        address: res.employee.address || '',
        emergencyContactName: res.employee.emergency_contact_name || '',
        emergencyContactPhone: res.employee.emergency_contact_phone || '',
        emergencyContactRelation: res.employee.emergency_contact_relation || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/employees/me/profile', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setSuccess('Your contact details have been updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const uploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !emp) return;
    const fd = new FormData();
    fd.append('photo', file);
    await apiFetch(`/api/employees/${emp.id}/photo`, { method: 'POST', body: fd });
    setSuccess('Profile photo updated.');
    await load();
  };

  if (loading) return <LoadingSpinner />;
  if (!emp) return <AlertBanner type="error" message={error || 'No employee profile'} />;

  return (
    <div className="space-y-6">
      <PageHeader title="My Profile" subtitle="View your official employment record and update permitted personal contact details" />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Read-only official information */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b border-slate-100">
          {emp.profile_photo_path ? (
            <img src={`/api/employees/${emp.id}/photo`} alt="Profile" className="w-16 h-16 rounded-full object-cover border border-slate-200" />
          ) : (
            <div className="w-16 h-16 rounded-full bg-blue-100 text-blue-700 font-bold text-xl flex items-center justify-center">
              {emp.full_name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <h2 className="text-lg font-bold text-slate-900">{emp.full_name}</h2>
            <p className="text-xs text-slate-500">{emp.employee_code} • {emp.job_title || 'Employee'} • {emp.department_name || 'No Dept'}</p>
            <label className="inline-block mt-2 text-xs text-blue-600 font-medium cursor-pointer hover:underline">
              Upload Profile Photo
              <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={uploadPhoto} className="hidden" />
            </label>
          </div>
        </div>

        <h3 className="text-xs font-semibold uppercase text-slate-500 mt-4 mb-3">Official Employment Details (Managed by Admin)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div><span className="text-xs text-slate-500 block">Employee ID</span>{emp.employee_code}</div>
          <div><span className="text-xs text-slate-500 block">Email</span>{emp.email}</div>
          <div><span className="text-xs text-slate-500 block">Manager</span>{emp.manager_name || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Start Date</span>{emp.start_date}</div>
          <div><span className="text-xs text-slate-500 block">Employment Status</span><StatusBadge status={emp.employment_status} /></div>
          <div><span className="text-xs text-slate-500 block">Verification Status</span><StatusBadge status={emp.verification_status} /></div>
        </div>
        <h3 className="text-xs font-semibold uppercase text-slate-500 mt-5 mb-3">Right to Work / Compliance (View Only)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div><span className="text-xs text-slate-500 block">NI Number</span>{emp.ni_number || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Share Code</span>{emp.share_code || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Passport Number</span>{emp.passport_number || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Passport Expiry</span>{emp.passport_expiry_date || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Right to Work</span>{emp.right_to_work_status || '—'}</div>
          <div><span className="text-xs text-slate-500 block">Visa</span>{emp.visa_type || '—'} {emp.visa_expiry_date ? `(exp ${emp.visa_expiry_date})` : ''}</div>
        </div>
      </div>

      {/* Editable personal details */}
      <form onSubmit={handleSave} className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">Editable Personal Details</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          {allowNameEdit && (
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Phone Number</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Address</label>
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Emergency Contact Name</label>
            <input value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Emergency Contact Phone</label>
            <input value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Relationship</label>
            <input value={form.emergencyContactRelation} onChange={(e) => setForm({ ...form, emergencyContactRelation: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Save className="w-4 h-4" /> Save Personal Details
          </button>
        </div>
      </form>
    </div>
  );
}
