import React, { useEffect, useState } from 'react';
import { Save, DatabaseBackup, Plus, Trash2, SlidersHorizontal } from 'lucide-react';
import { FEATURE_DEFS, FeatureKey, normaliseFeatures } from '../../config/features';
import { PersonalSettings } from '../../components/PersonalSettings';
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
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [permSearch, setPermSearch] = useState('');
  const [permSaving, setPermSaving] = useState(false);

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
        apiFetch<{ categories: Array<{ id: number; name: string; requires_verification: number }> }>('/api/documents/categories').catch(() => ({ categories: [] })),
        apiFetch<{ roles: typeof roles; permissions: typeof permissions }>('/api/admin/roles'),
      ]);
      setSettings(sRes.settings);
      setDepartments(dRes.departments);
      setCategories(cRes.categories);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
      const editable = rRes.roles.filter((r) => r.name !== 'admin');
      setSelectedRoleId((prev) => (prev && editable.some((r) => r.id === prev) ? prev : editable[0]?.id ?? null));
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

  const saveRolePerms = async (roleId: number, permissionIds: number[]) => {
    setPermSaving(true);
    try {
      await apiFetch(`/api/admin/roles/${roleId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds: Array.from(new Set(permissionIds)) }),
      });
      await load();
      setSuccess('Permissions updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update permissions');
    } finally {
      setPermSaving(false);
    }
  };

  const toggleRolePerm = async (roleId: number, permId: number, currentIds: number[]) => {
    const next = currentIds.includes(permId) ? currentIds.filter((id) => id !== permId) : [...currentIds, permId];
    await saveRolePerms(roleId, next);
  };

  const setRolePerms = async (roleId: number, next: number[]) => {
    await saveRolePerms(roleId, next);
  };

  const features = normaliseFeatures(settings.feature_toggles);
  const saveToggle = async (patch: Record<string, unknown>, message: string) => {
    setError(null);
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      const res = await apiFetch<{ settings: Record<string, unknown> }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setSettings((prev) => ({ ...prev, ...res.settings }));
      await refreshPublicSettings();
      setSuccess(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save setting');
      await load();
    }
  };
  const toggleFeature = (key: FeatureKey, label: string, on: boolean) =>
    saveToggle({ feature_toggles: { ...features, [key]: on } }, `${label} turned ${on ? 'on' : 'off'}. Data is preserved.`);

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings Centre"
        subtitle="Turn features on or off, company branding, timezone, departments, categories and permissions."
        actions={
          (user?.roleName === 'admin' || user?.roleName === 'owner') ? (
            <button type="button" onClick={triggerBackup} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              <DatabaseBackup className="w-4 h-4" /> Create DB Backup
            </button>
          ) : null
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* Settings Centre: turn whole features on/off for the company */}
      <div className="card p-5 shadow-xs space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4" /> Features on / off
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Turn off anything your company does not use. It disappears from menus for everyone and its
            pages show a friendly message. Nothing is deleted — turn it back on any time.
            Dashboard, People, My space, billing, settings and security always stay on.
          </p>
        </div>
        {Array.from(new Set(FEATURE_DEFS.map((f) => f.group))).map((group) => (
          <div key={group}>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">{group}</h3>
            <div className="divide-y divide-slate-100">
              {FEATURE_DEFS.filter((f) => f.group === group).map((f) => (
                <div key={f.key} className="py-2.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">{f.label}</div>
                    <div className="text-xs text-slate-500">{f.description}</div>
                  </div>
                  <ToggleSwitch
                    label={f.label}
                    checked={features[f.key]}
                    onChange={(on) => void toggleFeature(f.key, f.label, on)}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Automation &amp; security</h3>
          <div className="divide-y divide-slate-100">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-800">Automatic daily reminders</div>
                <div className="text-xs text-slate-500">Visa, passport, probation and interview reminders every morning.</div>
              </div>
              <ToggleSwitch
                label="Automatic daily reminders"
                checked={settings.daily_reminders_enabled !== false}
                onChange={(on) => void saveToggle({ daily_reminders_enabled: on }, `Daily reminders turned ${on ? 'on' : 'off'}.`)}
              />
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-800">Require 2FA for owners &amp; admins</div>
                <div className="text-xs text-slate-500">Owners and admins must set up two-factor authentication.</div>
              </div>
              <ToggleSwitch
                label="Require two-factor authentication for owners and admins"
                checked={Boolean(settings.require_two_factor_admins)}
                onChange={(on) => void saveToggle({ require_two_factor_admins: on }, `Admin 2FA requirement turned ${on ? 'on' : 'off'}.`)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="card p-5 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">My appearance &amp; notifications</h2>
        <PersonalSettings />
      </div>

      {/* Core Settings Form */}
      <form onSubmit={saveSettings} className="card p-5 shadow-xs space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Company & Operational Configuration</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="block text-xs font-medium mb-1">Company Name</label>
            <input value={String(settings.company_name || '')} onChange={(e) => setSettings({ ...settings, company_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" htmlFor="brand-color">Brand Colour</label>
            <div className="flex items-center gap-2">
              <input id="brand-color" type="color" value={String(settings.brand_color || '#2563eb')} onChange={(e) => setSettings({ ...settings, brand_color: e.target.value })} className="w-10 h-9 rounded-lg border border-slate-300 bg-white cursor-pointer" />
              <input aria-label="Brand colour hex value" value={String(settings.brand_color || '#2563eb')} onChange={(e) => setSettings({ ...settings, brand_color: e.target.value })} className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Used across the workspace, sign-in page and offer letters.</p>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Email</label>
            <input type="email" value={String(settings.company_email || '')} onChange={(e) => setSettings({ ...settings, company_email: e.target.value })} placeholder="hr@yourcompany.co.uk" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Phone</label>
            <input type="tel" value={String(settings.company_phone || '')} onChange={(e) => setSettings({ ...settings, company_phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Company Address</label>
            <input value={String(settings.company_address || '')} onChange={(e) => setSettings({ ...settings, company_address: e.target.value })} placeholder="Used on offer letters" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Country / Currency</label>
            <div className="flex gap-2">
              <input aria-label="Country" value={String(settings.country || 'United Kingdom')} onChange={(e) => setSettings({ ...settings, country: e.target.value })} className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              <select aria-label="Currency" value={String(settings.currency || 'GBP')} onChange={(e) => setSettings({ ...settings, currency: e.target.value })} className="shrink-0 max-w-[38%] px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="GBP">GBP (£)</option>
                <option value="EUR">EUR (€)</option>
                <option value="USD">USD ($)</option>
                <option value="INR">INR (₹)</option>
              </select>
            </div>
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
            <label className="block text-xs font-medium mb-1">Reminder Lead Time</label>
            <select value={Number(settings.reminder_lead_days || 90)} onChange={(e) => setSettings({ ...settings, reminder_lead_days: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value={90}>90 days before expiry</option>
              <option value={60}>60 days before expiry</option>
              <option value={30}>30 days before expiry</option>
              <option value={7}>7 days before expiry</option>
            </select>
            <p className="text-[11px] text-slate-400 mt-1">Daily reminders start this far ahead; then again at 30 and 7 days.</p>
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
        <div className="card p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Departments</h3>
          <div className="flex flex-wrap gap-2 mb-3">
            <input placeholder="Name" value={newDept.name} onChange={(e) => setNewDept({ ...newDept, name: e.target.value })} className="flex-1 min-w-[120px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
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

        <div className="card p-5 shadow-xs">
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

      {/* Role Permissions Matrix (Admin editable) */}
      {(user?.roleName === 'admin' || user?.roleName === 'owner') && (() => {
        const editableRoles = roles.filter((r) => r.name !== 'admin');
        const selectedRole = editableRoles.find((r) => r.id === selectedRoleId) || editableRoles[0];
        const q = permSearch.trim().toLowerCase();
        const filteredPerms = permissions.filter((p) => !q || p.resource.includes(q) || p.action.includes(q) || `${p.resource}:${p.action}`.includes(q));
        const byResource = filteredPerms.reduce<Record<string, typeof permissions>>((acc, p) => { (acc[p.resource] ||= []).push(p); return acc; }, {});
        const coreActions = ['view', 'create', 'edit', 'delete', 'approve', 'export'];

        return (
          <div className="card shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Role Permissions</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Simple role-based access control. Select a role, then toggle module actions. Saves instantly.</p>
                </div>
                <div className="text-xs text-slate-500">{permSaving ? 'Saving…' : 'Auto-saved'}</div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {editableRoles.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRoleId(r.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${selectedRole?.id === r.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
                  >
                    {r.display_name} <span className={selectedRole?.id === r.id ? 'text-slate-300' : 'text-slate-400'}>({r.permissionIds.length})</span>
                  </button>
                ))}
              </div>
            </div>

            {selectedRole && (
              <div className="p-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                  <input
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    placeholder="Search module or action (e.g. employees, approve)"
                    className="w-full sm:w-80 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <div className="flex gap-2 text-xs">
                    <button type="button" onClick={() => setRolePerms(selectedRole.id, permissions.map((p) => p.id))} className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50">Allow all</button>
                    <button type="button" onClick={() => setRolePerms(selectedRole.id, [])} className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50">Clear all</button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="grid grid-cols-[1.4fr_repeat(6,minmax(52px,72px))_minmax(120px,1fr)] gap-2 px-3 py-2 bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                    <div>Module</div>
                    {coreActions.map((a) => <div key={a} className="text-center capitalize">{a}</div>)}
                    <div>Other</div>
                  </div>
                  <div className="max-h-[460px] overflow-auto divide-y divide-slate-100">
                    {Object.entries(byResource).sort(([a], [b]) => a.localeCompare(b)).map(([resource, perms]) => {
                      const permByAction = new Map(perms.map((p) => [p.action, p]));
                      const otherPerms = perms.filter((p) => !coreActions.includes(p.action));
                      const selectedCount = perms.filter((p) => selectedRole.permissionIds.includes(p.id)).length;
                      const allSelected = selectedCount === perms.length;
                      return (
                        <div key={resource} className="grid grid-cols-[1.4fr_repeat(6,minmax(52px,72px))_minmax(120px,1fr)] gap-2 px-3 py-2.5 items-start text-xs">
                          <div>
                            <label className="flex items-center gap-2 font-medium text-slate-800">
                              <input
                                type="checkbox"
                                checked={allSelected}
                                onChange={() => {
                                  const ids = perms.map((p) => p.id);
                                  const next = allSelected ? selectedRole.permissionIds.filter((id) => !ids.includes(id)) : [...selectedRole.permissionIds, ...ids];
                                  setRolePerms(selectedRole.id, next);
                                }}
                              />
                              <span className="capitalize">{resource.replace(/_/g, ' ')}</span>
                            </label>
                            <div className="text-[10px] text-slate-400 ml-5">{selectedCount}/{perms.length} allowed</div>
                          </div>
                          {coreActions.map((action) => {
                            const perm = permByAction.get(action);
                            return (
                              <div key={action} className="flex justify-center pt-0.5">
                                {perm ? (
                                  <input
                                    type="checkbox"
                                    checked={selectedRole.permissionIds.includes(perm.id)}
                                    onChange={() => toggleRolePerm(selectedRole.id, perm.id, selectedRole.permissionIds)}
                                    aria-label={`${resource} ${action}`}
                                  />
                                ) : <span className="text-slate-300">—</span>}
                              </div>
                            );
                          })}
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {otherPerms.length === 0 ? <span className="text-slate-300">—</span> : otherPerms.map((p) => (
                              <label key={p.id} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                                <input type="checkbox" checked={selectedRole.permissionIds.includes(p.id)} onChange={() => toggleRolePerm(selectedRole.id, p.id, selectedRole.permissionIds)} />
                                <span className="capitalize">{p.action}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    {Object.keys(byResource).length === 0 && <div className="px-3 py-8 text-center text-sm text-slate-500">No permissions match your search.</div>}
                  </div>
                </div>
                <div className="text-[11px] text-slate-500">Tip: use module checkbox to allow/remove all actions in that module. Admin role permissions are locked.</div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}


function ToggleSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${label}: ${checked ? 'on' : 'off'}`}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors cursor-pointer ${checked ? 'bg-brand' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}
