import React, { useEffect, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeePayslipsPage() {
  const [payslips, setPayslips] = useState<Array<Record<string, unknown>>>([]);
  const [allowUpload, setAllowUpload] = useState(false);
  const [year, setYear] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const qs = year ? `?year=${year}` : '';
      const res = await apiFetch<{ payslips: Array<Record<string, unknown>>; allowEmployeeUpload: boolean }>(
        `/api/payslips/me${qs}`
      );
      setPayslips(res.payslips);
      setAllowUpload(res.allowEmployeeUpload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payslips');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [year]);

  const submitUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (title) fd.append('title', title);
    await apiFetch('/api/payslips/me/upload', { method: 'POST', body: fd });
    setUploadOpen(false);
    setFile(null);
    setTitle('');
    setSuccess('Document submitted for Admin review (not treated as an official payslip until reviewed).');
    await load();
  };

  return (
    <div>
      <PageHeader
        title="My Payslips"
        subtitle="View and securely download your monthly payslips"
        actions={
          allowUpload ? (
            <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium">
              <Upload className="w-4 h-4" /> Submit Document for Review
            </button>
          ) : null
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4">
        <input type="number" placeholder="Filter by year (e.g. 2026)" value={year} onChange={(e) => setYear(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white" />
      </div>

      {loading ? <LoadingSpinner /> : payslips.length === 0 ? <EmptyState title="No payslips available" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payslips.filter((x)=>{const q=search.toLowerCase().trim(); return !q||[x.title,x.pay_month,x.pay_year,x.delivery_status].some(v=>String(v??"").toLowerCase().includes(q));}).map((p) => (
                  <tr key={String(p.id)}>
                    <td className="px-4 py-3 font-semibold">{String(p.pay_month).padStart(2, '0')}/{String(p.pay_year)}</td>
                    <td className="px-4 py-3">{String(p.title)}</td>
                    <td className="px-4 py-3"><StatusBadge status={String(p.status)} /></td>
                    <td className="px-4 py-3">{formatDateTime(String(p.created_at))}</td>
                    <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                      <a href={`/api/payslips/${p.id}/download?inline=true`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-600 font-medium hover:text-blue-600">View</a>
                      <a href={`/api/payslips/${p.id}/download`} className="inline-flex items-center gap-1 text-blue-600 font-medium hover:underline">
                        <Download className="w-3.5 h-3.5" /> Download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Submit Payslip-Related Document">
        <form onSubmit={submitUpload} className="space-y-3">
          <input required placeholder="Document Title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" required onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
