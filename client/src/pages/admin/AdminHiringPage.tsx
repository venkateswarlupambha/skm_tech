import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, ArrowRight } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { EmployeeRow } from '../../types';
import { AlertBanner, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';

interface TemplateItem {
  id: number;
  title: string;
  description: string;
  sort_order: number;
  is_required: number;
}

export function AdminHiringPage() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [search, setSearch] = useState('');
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const [eRes, tRes] = await Promise.all([
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ templates: TemplateItem[] }>('/api/employees/onboarding/templates'),
      ]);
      setEmployees(eRes.employees);
      setTemplates(tRes.templates);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const addTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await apiFetch('/api/employees/onboarding/templates', {
      method: 'POST',
      body: JSON.stringify({ title: newTitle.trim(), sortOrder: templates.length + 1, isRequired: true }),
    });
    setNewTitle('');
    await load();
  };

  const deleteTemplate = async (id: number) => {
    await apiFetch(`/api/employees/onboarding/templates/${id}`, { method: 'DELETE' });
    await load();
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <PageHeader
        title="Hiring & Onboarding"
        subtitle="Track employee onboarding progress and configure standard onboarding checklists"
        actions={
          <button
            type="button"
            onClick={() => navigate('/admin/employees?action=add')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" /> Hire New Employee
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Employee Onboarding Pipeline</h2>
          <div className="divide-y divide-slate-100">
            {employees.map((e) => (
              <div key={e.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-slate-900">{e.full_name} ({e.employee_code})</div>
                  <div className="text-xs text-slate-500">
                    Start: {e.start_date} • {e.department_name || 'No Dept'} • {e.onboarding_done || 0}/{e.onboarding_total || 0} checklist items
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={e.onboarding_status} />
                  <button
                    type="button"
                    onClick={() => navigate(`/admin/employees/${e.id}`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-xs font-medium text-slate-700"
                  >
                    Manage <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900 mb-1">Configurable Checklist Template</h2>
          <p className="text-xs text-slate-500 mb-3">Applied automatically to newly hired employees.</p>
          <form onSubmit={addTemplate} className="flex gap-2 mb-4">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New checklist step..."
              className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">
              Add
            </button>
          </form>
          <div className="space-y-2">
            {templates.map((t, idx) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 text-xs">
                <span className="text-slate-800">{idx + 1}. {t.title}</span>
                <button type="button" onClick={() => deleteTemplate(t.id)} className="text-slate-400 hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
