import React, { useEffect, useState } from 'react';
import { Save, DatabaseBackup, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { Department } from '../../types';
import { AlertBanner, LoadingSpinner, PageHeader } from '../../components/UI';
import { useAuth } from '../../context/AuthContext';

export function AdminSettingsPage() {
  const { user, refreshPublicSettings } = useAuth();
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [departments, setDepartments] = useState<Department[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string; requires_verification: number }>>([]);
  const [roles, setRoles] = useState<Array<{ id: number; name: string; display_name: string; permissionIds: number[] }>>([]);
  const [permissions, setPermissions] = useState<Array<{ id: number; resource: string; action: string }>>([]);

  const [newDept, setNewDept] = useState({ name: '', code: '' });
  const [newCat, setNewCat] = useState({ name: '', requiresVerification: true });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [sRes, dRes, cRes, rRes] = await Promise.all([
        apiFetch<{ settings: Record<string, unknown> }>('/api/admin/settings'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
        apiFetch<{ categories: Array<{ id: number; name: string; requires_verification: number }> }>('/api/documents/categories'),
        apiFetch<{ roles: typeof roles; permissions: typeof permissions }>('/api/admin/roles'),
      ]);
      setSettings(sRes.settings);
      setDepartments(dRes.departments);
      setCategories(cRes.categories);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      await refreshPublicSettings();
      setSuccess('Settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    }
  };

  const uploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('logo', file);
    await apiFetch('/api/admin/settings/logo', { method: 'POST', body: fd });
    await refreshPublicSettings();
    setSuccess('Company logo updated.');
  };

  const triggerBackup = async () => {
    const res = await apiFetch<{ filename: string }>('/api/admin/backup', { method: 'POST' });
    setSuccess(`Database backup created: ${res.filename}`);
  };

  const toggleRolePerm = async (roleId: number, permId: number, currentIds: number[]) => {
    const next = currentIds.includes(permId)
      ? currentIds.filter((id) => id !== permId)
      : [...currentIds, permId];
    await apiFetch(`/api/admin/roles/${roleId}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissionIds: next }),
    });
    await load();
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings"
        subtitle="Configure company details, timezone, attendance & shift rules, departments, categories, permissions, and backups"
        actions={
          user?.roleName === 'super_admin' ? (
            <button type="button" onClick={triggerBackup} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              <DatabaseBackup className="w-4 h-4" /> Create DB Backup
            </button>
          ) : null
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Core Settings Form */}
      <form onSubmit={saveSettings} className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Company & Operational Configuration</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="block text-xs font-medium mb-1">Company Name</label>
            <input value={String(settings.company_name || '')} onChange={(e) => setSettings({ ...settings, company_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Timezone (IANA)</label>
            <select value={String(settings.timezone || 'Europe/London')} onChange={(e) => setSettings({ ...settings, timezone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="Europe/London">Europe/London</option>
              <option value="Asia/Kolkata">Asia/Kolkata</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Asia/Dubai">Asia/Dubai</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Logo</label>
            <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg" onChange={uploadLogo} className="text-xs pt-1" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Date Format</label>
            <select value={String(settings.date_format || 'DD/MM/YYYY')} onChange={(e) => setSettings({ ...settings, date_format: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Time Format</label>
            <select value={String(settings.time_format || '24h')} onChange={(e) => setSettings({ ...settings, time_format: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="24h">24-hour</option>
              <option value="12h">12-hour</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Week Start Day</label>
            <select value={String(settings.week_start_day || 'monday')} onChange={(e) => setSettings({ ...settings, week_start_day: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="monday">Monday</option>
              <option value="sunday">Sunday</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Late Arrival Grace (mins)</label>
            <input type="number" min={0} value={Number(settings.attendance_grace_minutes || 10)} onChange={(e) => setSettings({ ...settings, attendance_grace_minutes: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Min Rest Between Shifts (hours)</label>
            <input type="number" min={0} value={Number(settings.min_rest_hours_between_shifts || 11)} onChange={(e) => setSettings({ ...settings, min_rest_hours_between_shifts: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={Boolean(settings.allow_employee_payslip_upload)} onChange={(e) => setSettings({ ...settings, allow_employee_payslip_upload: e.target.checked })} />
              Allow Employee Payslip Uploads
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={Boolean(settings.allow_employee_profile_name_edit)} onChange={(e) => setSettings({ ...settings, allow_employee_profile_name_edit: e.target.checked })} />
              Allow Employees to Edit Full Name
            </label>
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Save className="w-4 h-4" /> Save Settings
          </button>
        </div>
      </form>

      {/* Departments & Document Categories */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Departments</h3>
          <div className="flex gap-2 mb-3">
            <input placeholder="Name" value={newDept.name} onChange={(e) => setNewDept({ ...newDept, name: e.target.value })} className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            <input placeholder="Code" value={newDept.code} onChange={(e) => setNewDept({ ...newDept, code: e.target.value })} className="w-24 px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            <button
              type="button"
              onClick={async () => {
                if (!newDept.name || !newDept.code) return;
                await apiFetch('/api/admin/departments', { method: 'POST', body: JSON.stringify(newDept) });
                setNewDept({ name: '', code: '' });
                await load();
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {departments.map((d) => (
              <div key={d.id} className="py-2 flex justify-between items-center">
                <span><strong>{d.name}</strong> ({d.code}) — {d.employee_count || 0} active</span>
                <button type="button" onClick={async () => { await apiFetch(`/api/admin/departments/${d.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Document Categories</h3>
          <div className="flex gap-2 mb-3">
            <input placeholder="Category Name" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={newCat.requiresVerification} onChange={(e) => setNewCat({ ...newCat, requiresVerification: e.target.checked })} />
              Verify
            </label>
            <button
              type="button"
              onClick={async () => {
                if (!newCat.name) return;
                await apiFetch('/api/documents/categories', { method: 'POST', body: JSON.stringify(newCat) });
                setNewCat({ name: '', requiresVerification: true });
                await load();
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {categories.map((c) => (
              <div key={c.id} className="py-2 flex justify-between">
                <strong>{c.name}</strong>
                <span className="text-slate-500">{c.requires_verification ? 'Requires Verification' : 'Standard'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Role Permissions Matrix (Super Admin editable) */}
      {user?.roleName === 'super_admin' && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">Role-Based Permissions (Super Admin Control)</h3>
          <p className="text-xs text-slate-500 mb-4">Configure granular view/create/edit/delete/approve/export permissions for Manager and Admin roles.</p>
          <div className="space-y-4">
            {roles.filter((r) => r.name !== 'super_admin').map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-xl p-3">
                <div className="font-semibold text-xs text-slate-900 mb-2">{r.display_name} ({r.permissionIds.length} permissions)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-1.5 text-[11px]">
                  {permissions.slice(0, 48).map((p) => (
                    <label key={p.id} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r.permissionIds.includes(p.id)}
                        onChange={() => toggleRolePerm(r.id, p.id, r.permissionIds)}
                      />
                      <span className="truncate">{p.resource}:{p.action}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
