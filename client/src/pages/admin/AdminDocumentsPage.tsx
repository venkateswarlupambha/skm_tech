import React, { useEffect, useState } from 'react';
import { Upload, Download, Trash2, Edit2, Folder, FolderOpen, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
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
    documentDate: '',
    expiryDate: '',
    notes: '',
    isPrivate: true,
  });
  const [editTitle, setEditTitle] = useState('');
  const [editFolder, setEditFolder] = useState('');
  const [editDate, setEditDate] = useState('');
  const [view, setView] = useState<'folders' | 'table'>('folders');
  const [yearFilter, setYearFilter] = useState('all');
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});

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
      if (form.documentDate) fd.append('documentDate', form.documentDate);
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
      body: JSON.stringify({ title: editTitle, folderName: editFolder, documentDate: editDate || undefined }),
    });
    setEditDoc(null);
    setSuccess('Document updated.');
    await load();
  };

  const docYear = (d: Record<string, unknown>) => String(d.document_date || d.created_at || '').slice(0, 4) || 'Unknown year';
  const years = Array.from(new Set(docs.map(docYear))).sort().reverse();
  const visibleDocs = docs.filter((d) => {
    if (yearFilter !== 'all' && docYear(d) !== yearFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [d.title, d.original_filename, d.employee_name, d.employee_code, d.category_name, d.folder_name, docYear(d)]
      .some((v) => String(v ?? '').toLowerCase().includes(q));
  });
  // Folder tree: Employee (or Company) -> Year -> Category/Folder
  const folderTree = new Map<string, Map<string, Map<string, Array<Record<string, unknown>>>>>();
  for (const d of visibleDocs) {
    const owner = d.employee_name ? `${d.employee_name} (${d.employee_code || ''})` : 'Company documents';
    const year = docYear(d);
    const folder = String(d.folder_name || d.category_name || 'General');
    if (!folderTree.has(owner)) folderTree.set(owner, new Map());
    const byYear = folderTree.get(owner)!;
    if (!byYear.has(year)) byYear.set(year, new Map());
    const byFolder = byYear.get(year)!;
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder)!.push(d);
  }
  const toggleFolder = (key: string) => setOpenFolders((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  const isOpen = (key: string) => openFolders[key] ?? true;

  const docRow = (d: Record<string, unknown>) => (
    <div key={String(d.id)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-slate-50">
      <div className="min-w-0">
        <div className="text-sm font-medium text-slate-900 truncate">{String(d.title)}</div>
        <div className="text-xs text-slate-500 truncate">
          {String(d.original_filename)} • {formatUkDate(String(d.document_date || d.created_at || ''))}
          {d.category_name ? ` • ${String(d.category_name)}` : ''}
          {Number(d.is_private) === 1 ? ' • Private' : ' • Shared'}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <StatusBadge status={String(d.verification_status)} />
        <a href={`/api/documents/${d.id}/download`} aria-label={`Download ${String(d.title)}`} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"><Download className="w-4 h-4" /></a>
        <button type="button" aria-label={`Rename or move ${String(d.title)}`} onClick={() => { setEditDoc(d); setEditTitle(String(d.title)); setEditFolder(String(d.folder_name)); setEditDate(String(d.document_date || '')); }} className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"><Edit2 className="w-4 h-4" /></button>
        <button type="button" aria-label={`Delete ${String(d.title)}`} onClick={async () => { if (window.confirm('Delete this document?')) { await apiFetch(`/api/documents/${d.id}`, { method: 'DELETE' }); await load(); } }} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"><Trash2 className="w-4 h-4" /></button>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Document Management"
        subtitle="Folder view by employee, year and document type — including historical documents from previous years"
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Upload className="w-4 h-4" /> Upload Documents
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search documents, employees, years..." aria-label="Search documents" className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72 bg-white" />
        <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} aria-label="Filter by document year" className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="all">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Document view">
          <button type="button" aria-pressed={view === 'folders'} onClick={() => setView('folders')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${view === 'folders' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}><LayoutGrid className="w-3.5 h-3.5" /> Folders</button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${view === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}><List className="w-3.5 h-3.5" /> Table</button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {['all', 'company', 'policy', 'contract', 'employee', 'supporting', 'certificate', 'other'].map((s) => (
          <button key={s} type="button" onClick={() => setScopeFilter(s)} className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${scopeFilter === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {s}
          </button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : visibleDocs.length === 0 ? (
        <EmptyState title={docs.length === 0 ? 'No documents uploaded yet' : 'No documents match your search'} description="Upload documents — including historical files from previous years — and they will be organised here by employee, year and type." />
      ) : view === 'folders' ? (
        <div className="space-y-3">
          {Array.from(folderTree.entries()).map(([owner, byYear]) => (
            <section key={owner} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" aria-label={`Documents for ${owner}`}>
              <button type="button" onClick={() => toggleFolder(owner)} aria-expanded={isOpen(owner)} className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-slate-50">
                <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${isOpen(owner) ? 'rotate-90' : ''}`} />
                {isOpen(owner) ? <FolderOpen className="w-5 h-5 text-amber-500" /> : <Folder className="w-5 h-5 text-amber-500" />}
                <span className="text-sm font-semibold text-slate-900">{owner}</span>
                <span className="text-xs text-slate-500">{Array.from(byYear.values()).reduce((n, byFolder) => n + Array.from(byFolder.values()).reduce((m, arr) => m + arr.length, 0), 0)} document(s)</span>
              </button>
              {isOpen(owner) && (
                <div className="px-3 pb-3 space-y-2">
                  {Array.from(byYear.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([year, byFolder]) => (
                    <div key={year} className="rounded-lg border border-slate-100">
                      <button type="button" onClick={() => toggleFolder(`${owner}|${year}`)} aria-expanded={isOpen(`${owner}|${year}`)} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 rounded-lg">
                        <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen(`${owner}|${year}`) ? 'rotate-90' : ''}`} />
                        <Folder className="w-4 h-4 text-amber-500" />
                        <span className="text-sm font-medium text-slate-800">{year}</span>
                      </button>
                      {isOpen(`${owner}|${year}`) && (
                        <div className="px-2 pb-2 space-y-1">
                          {Array.from(byFolder.entries()).map(([folder, items]) => (
                            <div key={folder}>
                              <div className="flex items-center gap-1.5 px-2 pt-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                <Folder className="w-3.5 h-3.5 text-slate-400" /> {folder} <span className="font-normal normal-case">({items.length})</span>
                              </div>
                              <div className="divide-y divide-slate-50">{items.map(docRow)}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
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
                {visibleDocs.map((d) => (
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
            <input placeholder="Folder Name (e.g. 2024/Contracts)" value={form.folderName} onChange={(e) => setForm({ ...form, folderName: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <label className="text-xs text-slate-600">Document date (for historical files)
              <input type="date" value={form.documentDate} onChange={(e) => setForm({ ...form, documentDate: e.target.value })} className="mt-0.5 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </label>
          </div>
          <label className="block text-xs text-slate-600">Expiry date (optional)
            <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="mt-0.5 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </label>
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
          <input required value={editFolder} onChange={(e) => setEditFolder(e.target.value)} placeholder="Folder" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <label className="block text-xs text-slate-600">Document date (year folder)
            <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="mt-0.5 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditDoc(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
