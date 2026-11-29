import React, { useEffect, useState } from 'react';
import { Upload, Download, Trash2, Edit2 } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { EmployeeRow } from '../../types';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function AdminDocumentsPage() {
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [scopeFilter, setScopeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [editDoc, setEditDoc] = useState<Record<string, unknown> | null>(null);
  const [files, setFiles] = useState<FileList | null>(null);
  const [form, setForm] = useState({
    title: '',
    scope: 'employee',
    ownerEmployeeId: '',
    categoryId: '',
    folderName: 'General',
    expiryDate: '',
    notes: '',
    isPrivate: true,
  });
  const [editTitle, setEditTitle] = useState('');
  const [editFolder, setEditFolder] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (scopeFilter !== 'all') qs.set('scope', scopeFilter);
      const [dRes, cRes, eRes] = await Promise.all([
        apiFetch<{ documents: Array<Record<string, unknown>> }>(`/api/documents?${qs.toString()}`),
        apiFetch<{ categories: Array<{ id: number; name: string }> }>('/api/documents/categories'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
      ]);
      setDocs(dRes.documents);
      setCategories(cRes.categories);
      setEmployees(eRes.employees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [scopeFilter]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files || files.length === 0) return;
    setError(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      if (form.title) fd.append('title', form.title);
      fd.append('scope', form.scope);
      if (form.ownerEmployeeId) fd.append('ownerEmployeeId', form.ownerEmployeeId);
      if (form.categoryId) fd.append('categoryId', form.categoryId);
      fd.append('folderName', form.folderName);
      if (form.expiryDate) fd.append('expiryDate', form.expiryDate);
      fd.append('notes', form.notes);
      fd.append('isPrivate', String(form.isPrivate));

      await apiFetch('/api/documents/upload', { method: 'POST', body: fd });
      setUploadOpen(false);
      setFiles(null);
      setSuccess('Document(s) uploaded to private storage.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDoc) return;
    await apiFetch(`/api/documents/${editDoc.id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: editTitle, folderName: editFolder }),
    });
    setEditDoc(null);
    setSuccess('Document updated.');
    await load();
  };

  return (
    <div>
      <PageHeader
        title="Document Management"
        subtitle="Secure private document vault for company policies, contracts, certificates, and employee files"
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Upload className="w-4 h-4" /> Upload Documents
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      <div className="mb-4 flex flex-wrap gap-2">
        {['all', 'company', 'policy', 'contract', 'employee', 'supporting', 'certificate', 'other'].map((s) => (
          <button key={s} type="button" onClick={() => setScopeFilter(s)} className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${scopeFilter === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {s}
          </button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : docs.length === 0 ? <EmptyState title="No documents uploaded" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Owner / Scope</th>
                  <th className="px-4 py-3">Category / Folder</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Expiry</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(d.title)}</div>
                      <div className="text-slate-500">{String(d.original_filename)} (v{String(d.version)})</div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{String(d.employee_name || 'Company Wide')}</div>
                      <div className="text-slate-500 capitalize">{String(d.scope)} {Number(d.is_private) === 1 ? '• Private' : '• Shared'}</div>
                    </td>
                    <td className="px-4 py-3">{String(d.category_name || '—')} / {String(d.folder_name)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={String(d.verification_status)} />
                      {d.verified_at ? <div className="text-[10px] text-slate-400 mt-0.5">{formatDateTime(String(d.verified_at))}</div> : null}
                    </td>
                    <td className="px-4 py-3">{String(d.expiry_date || '—')}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <a href={`/api/documents/${d.id}/download`} className="inline-flex items-center gap-1 text-blue-600 hover:underline"><Download className="w-3.5 h-3.5" /></a>
                      <button type="button" onClick={() => { setEditDoc(d); setEditTitle(String(d.title)); setEditFolder(String(d.folder_name)); }} className="text-slate-500 hover:text-slate-900"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={async () => { await apiFetch(`/api/documents/${d.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Document(s)">
        <form onSubmit={handleUpload} className="space-y-3">
          <input placeholder="Title (optional for multi-file)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="employee">Employee Document</option>
              <option value="supporting">Supporting Document</option>
              <option value="contract">Contract</option>
              <option value="certificate">Certificate</option>
              <option value="company">Company Document</option>
              <option value="policy">Policy</option>
              <option value="other">Other</option>
            </select>
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="">Category...</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <select value={form.ownerEmployeeId} onChange={(e) => setForm({ ...form, ownerEmployeeId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Company-wide (no specific employee)</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Folder Name" value={form.folderName} onChange={(e) => setForm({ ...form, folderName: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={form.isPrivate} onChange={(e) => setForm({ ...form, isPrivate: e.target.checked })} />
            Keep private (restricted to owner & authorised Admins)
          </label>
          <input type="file" multiple required onChange={(e) => setFiles(e.target.files)} className="w-full text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Upload</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editDoc)} onClose={() => setEditDoc(null)} title="Rename / Move Document">
        <form onSubmit={handleRename} className="space-y-3">
          <input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input required value={editFolder} onChange={(e) => setEditFolder(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditDoc(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
