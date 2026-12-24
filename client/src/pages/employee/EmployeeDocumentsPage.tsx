import React, { useEffect, useState } from 'react';
import { Upload, Download, PenLine, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeDocumentsPage() {
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [acceptDoc, setAcceptDoc] = useState<Record<string, unknown> | null>(null);
  const [typedName, setTypedName] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [files, setFiles] = useState<FileList | null>(null);
  const [form, setForm] = useState({ title: '', categoryId: '', notes: '', expiryDate: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [dRes, cRes] = await Promise.all([
        apiFetch<{ documents: Array<Record<string, unknown>> }>('/api/documents/me'),
        apiFetch<{ categories: Array<{ id: number; name: string }> }>('/api/documents/categories'),
      ]);
      setDocs(dRes.documents);
      setCategories(cRes.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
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
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      if (form.title) fd.append('title', form.title);
      if (form.categoryId) fd.append('categoryId', form.categoryId);
      if (form.expiryDate) fd.append('expiryDate', form.expiryDate);
      fd.append('notes', form.notes);

      await apiFetch('/api/documents/me/upload', { method: 'POST', body: fd });
      setUploadOpen(false);
      setFiles(null);
      setForm({ title: '', categoryId: '', notes: '', expiryDate: '' });
      setSuccess('Supporting document submitted privately for Admin verification.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptDoc) return;
    try {
      const res = await apiFetch<{ alreadyAccepted: boolean }>(`/api/documents/${acceptDoc.id}/accept`, {
        method: 'POST',
        body: JSON.stringify({ typedName, confirmed }),
      });
      setAcceptDoc(null); setTypedName(''); setConfirmed(false);
      setSuccess(res.alreadyAccepted
        ? 'You had already accepted this document — your original acceptance is on record.'
        : 'Thank you — your acceptance has been recorded with the date and time.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Acceptance failed');
    }
  };

  return (
    <div>
      <PageHeader
        title="My Documents"
        subtitle="Upload private supporting documents for verification and access company policies"
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Upload className="w-4 h-4" /> Submit Supporting Document
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4 flex flex-wrap gap-2">
        <input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search documents..." aria-label="Search documents" className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72 bg-white" />
        <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} aria-label="Filter by year" className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="all">All years</option>
          {Array.from(new Set(docs.map((d) => String(d.document_date || d.created_at || '').slice(0, 4)))).sort().reverse().map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {loading ? <LoadingSpinner /> : docs.length === 0 ? <EmptyState title="No documents available" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Category / Scope</th>
                  <th className="px-4 py-3">Verification Status</th>
                  <th className="px-4 py-3">Verified Date</th>
                  <th className="px-4 py-3">Acceptance</th><th className="px-4 py-3 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.filter((d) => {
                  const year = String(d.document_date || d.created_at || '').slice(0, 4);
                  if (yearFilter !== 'all' && year !== yearFilter) return false;
                  const q = search.trim().toLowerCase();
                  return !q || [d.title, d.original_filename, d.category_name, d.folder_name, year].some((v) => String(v ?? '').toLowerCase().includes(q));
                }).map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(d.title)}</div>
                      <div className="text-slate-500">{String(d.original_filename)} • {formatUkDate(String(d.document_date || d.created_at || ''))}{d.folder_name ? ` • ${String(d.folder_name)}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 capitalize">{String(d.category_name || d.scope)}</td>
                    <td className="px-4 py-3"><StatusBadge status={String(d.verification_status)} /></td>
                    <td className="px-4 py-3">{d.verified_at ? formatDateTime(String(d.verified_at)) : '—'}</td>
                    <td className="px-4 py-3">
                      {d.accepted_at ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Accepted {formatUkDate(String(d.accepted_at))}
                        </span>
                      ) : (
                        <button type="button" onClick={() => { setAcceptDoc(d); setTypedName(''); setConfirmed(false); }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-700">
                          <PenLine className="w-3.5 h-3.5" /> Read & Accept
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a href={`/api/documents/${d.id}/download`} className="inline-flex items-center gap-1 text-blue-600 font-medium hover:underline">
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

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Submit Supporting Document">
        <form onSubmit={handleUpload} className="space-y-3">
          <p className="text-xs text-slate-500">Submitted documents are private and visible only to you and authorised Administrators until verified.</p>
          <input required placeholder="Document Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Select Category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <textarea rows={2} placeholder="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="file" multiple required onChange={(e) => setFiles(e.target.files)} className="w-full text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(acceptDoc)} onClose={() => setAcceptDoc(null)} title="Accept Document">
        {acceptDoc && (
          <form onSubmit={handleAccept} className="space-y-3">
            <p className="text-sm text-slate-600">
              You are accepting <strong>{String(acceptDoc.title)}</strong>. Please download and read it first,
              then type your full name exactly as it appears on your employee record.
            </p>
            <a href={`/api/documents/${acceptDoc.id}/download`} className="inline-flex items-center gap-1 text-sm text-blue-600 font-medium hover:underline">
              <Download className="w-4 h-4" /> Download / read the document
            </a>
            <div>
              <label className="block text-xs font-medium mb-1" htmlFor="typed-name">Type your full name</label>
              <input id="typed-name" required value={typedName} onChange={(e) => setTypedName(e.target.value)}
                placeholder="e.g. Jane Smith" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input type="checkbox" required checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
              I confirm I have read and accept this document. I understand this records my typed-name
              acceptance with the date, time and IP address for the company audit trail.
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAcceptDoc(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
              <button type="submit" disabled={!confirmed || typedName.trim().length < 2}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50">
                Accept Document
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
