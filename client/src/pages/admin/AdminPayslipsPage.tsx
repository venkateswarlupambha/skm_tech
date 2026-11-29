import React, { useEffect, useState } from 'react';
import { Upload, Download, Trash2 } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { EmployeeRow } from '../../types';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function AdminPayslipsPage() {
  const [payslips, setPayslips] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [files, setFiles] = useState<FileList | null>(null);
  const [form, setForm] = useState({
    employeeId: '',
    payMonth: new Date().getMonth() + 1,
    payYear: new Date().getFullYear(),
    title: '',
    notes: '',
  });
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [pRes, eRes] = await Promise.all([
        apiFetch<{ payslips: Array<Record<string, unknown>> }>('/api/payslips'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
      ]);
      setPayslips(pRes.payslips);
      setEmployees(eRes.employees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payslips');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files || files.length === 0) return;
    setError(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      if (form.employeeId) fd.append('employeeId', form.employeeId);
      fd.append('payMonth', String(form.payMonth));
      fd.append('payYear', String(form.payYear));
      if (form.title) fd.append('title', form.title);
      fd.append('notes', form.notes);

      const res = await apiFetch<{ createdIds: number[]; unmatched: string[] }>('/api/payslips/upload', {
        method: 'POST',
        body: fd,
      });
      setUploadOpen(false);
      setFiles(null);
      setSuccess(`Uploaded ${res.createdIds.length} payslip(s) and notified assigned employees.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payslip upload failed');
    }
  };

  return (
    <div>
      <PageHeader
        title="Payslips"
        subtitle="Upload and distribute employee payslips securely (auto-matching supported)"
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer">
            <Upload className="w-4 h-4" /> Upload Payslips
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search payslips..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      {loading ? <LoadingSpinner /> : payslips.length === 0 ? <EmptyState title="No payslips uploaded yet" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Title & File</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payslips.filter((p) => { const q = search.toLowerCase().trim(); return !q || [p.employee_name, p.employee_code, p.pay_month, p.pay_year, p.title, p.original_filename, p.status, p.delivery_status].some((v) => String(v ?? '').toLowerCase().includes(q)); }).map((p) => (
                  <tr key={String(p.id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(p.employee_name)}</div>
                      <div className="text-slate-500">{String(p.employee_code)}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{String(p.pay_month).padStart(2, '0')}/{String(p.pay_year)}</td>
                    <td className="px-4 py-3">
                      <div>{String(p.title)}</div>
                      <div className="text-slate-500">{String(p.original_filename)}</div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={String(p.status)} /></td>
                    <td className="px-4 py-3"><StatusBadge status={String(p.delivery_status)} /></td>
                    <td className="px-4 py-3">{formatDateTime(String(p.created_at))}</td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <a href={`/api/payslips/${p.id}/download?inline=true`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-600 cursor-pointer">View</a>
                      <a href={`/api/payslips/${p.id}/download`} className="inline-flex items-center gap-1 text-blue-600 hover:underline cursor-pointer"><Download className="w-3.5 h-3.5" /></a>
                      <button type="button" onClick={async () => { await apiFetch(`/api/payslips/${p.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Official Payslip(s)">
        <form onSubmit={handleUpload} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Employee (for single upload, or leave blank for bulk filename matching e.g. SKM-0002.pdf)</label>
            <select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">Auto-match by Employee ID in filename (Bulk)</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium mb-1">Pay Month</label>
              <input type="number" min={1} max={12} required value={form.payMonth} onChange={(e) => setForm({ ...form, payMonth: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pay Year</label>
              <input type="number" min={2000} max={2100} required value={form.payYear} onChange={(e) => setForm({ ...form, payYear: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
          </div>
          <input placeholder="Title (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input placeholder="Notes (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" multiple required onChange={(e) => setFiles(e.target.files)} className="w-full text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Upload Payslip(s)</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
