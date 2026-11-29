import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader } from '../../components/UI';

const REPORT_TYPES = [
  { id: 'attendance', label: 'Attendance Report' },
  { id: 'login_activity', label: 'Login Activity Report' },
  { id: 'shifts', label: 'Shift & Rota Report' },
  { id: 'leave', label: 'Leave Report' },
  { id: 'tasks', label: 'Task Report' },
  { id: 'documents', label: 'Document & Verification Report' },
  { id: 'payslips', label: 'Payslip Delivery Report' },
];

export function AdminReportsPage() {
  const [type, setType] = useState('attendance');
  const [employeeId, setEmployeeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [status, setStatus] = useState('all');

  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildQuery = () => {
    const qs = new URLSearchParams();
    if (employeeId) qs.set('employeeId', employeeId);
    if (departmentId) qs.set('departmentId', departmentId);
    if (month) qs.set('month', month);
    if (year) qs.set('year', year);
    if (status !== 'all') qs.set('status', status);
    return qs.toString();
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [repRes, empRes, deptRes] = await Promise.all([
        apiFetch<{ columns: string[]; rows: Array<Record<string, unknown>> }>(`/api/reports/${type}?${buildQuery()}`),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
      ]);
      setColumns(repRes.columns);
      setRows(repRes.rows);
      setEmployees(empRes.employees);
      setDepartments(deptRes.departments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate report');
      setColumns([]);
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [type, employeeId, departmentId, month, year, status]);

  const qs = buildQuery();
  const statusChart = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const raw = String(r.status || r.verification_status || r.delivery_status || r.event_type || 'Unknown');
      const key = raw.replace(/_/g, ' ');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const colors = ['#2563eb', '#059669', '#d97706', '#e11d48', '#7c3aed', '#64748b', '#0891b2'];
    return Array.from(counts.entries()).map(([name, value], i) => ({ name, value, fill: colors[i % colors.length] })).slice(0, 8);
  }, [rows]);

  return (
    <div>
      <PageHeader
        title="Operational Reports & Exports"
        subtitle="Generate filtered reports and export to CSV, Excel (.xlsx), or PDF"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/api/reports/${type}/export?format=csv&${qs}`} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" /> CSV
            </a>
            <a href={`/api/reports/${type}/export?format=xlsx&${qs}`} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" /> Excel (.xlsx)
            </a>
            <a href={`/api/reports/${type}/export?format=pdf&${qs}`} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800">
              <Download className="w-3.5 h-3.5" /> PDF
            </a>
          </div>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <select value={type} onChange={(e) => setType(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white">
          {REPORT_TYPES.map((rt) => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
        </select>
        <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Employees</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
        </select>
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={month} onChange={(e) => setMonth(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Months</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{new Date(2025, m - 1, 1).toLocaleString('en', { month: 'long' })}</option>
          ))}
        </select>
        <input type="number" value={year} onChange={(e) => setYear(e.target.value)} placeholder="Year" className="px-3 py-2 border border-slate-300 rounded-lg text-xs" />
        <input value={status === 'all' ? '' : status} onChange={(e) => setStatus(e.target.value || 'all')} placeholder="Status filter..." className="px-3 py-2 border border-slate-300 rounded-lg text-xs" />
      </div>

      {loading ? <LoadingSpinner /> : rows.length === 0 ? <EmptyState title="No data matches selected filters" /> : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900 mb-1">Status Breakdown</h3>
              <p className="text-xs text-slate-500 mb-2">Distribution of report rows by status/type</p>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusChart} dataKey="value" nameKey="name" outerRadius={80} label>
                      {statusChart.map((e) => <Cell key={e.name} fill={e.fill} />)}
                    </Pie>
                    <Tooltip /><Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900 mb-1">Status Counts</h3>
              <p className="text-xs text-slate-500 mb-2">Quick comparison across statuses</p>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusChart} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} height={50} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]}>{statusChart.map((e) => <Cell key={e.name} fill={e.fill} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 font-medium">
              Showing {rows.length} record(s)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    {columns.map((c) => <th key={c} className="px-4 py-2.5 whitespace-nowrap">{c}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, 200).map((r, i) => (
                    <tr key={i}>
                      {columns.map((c) => <td key={c} className="px-4 py-2 whitespace-nowrap">{String(r[c] ?? '—')}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
