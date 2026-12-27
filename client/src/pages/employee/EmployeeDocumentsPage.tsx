import React, { useEffect, useState } from 'react';
import {
  Upload, Download, PenLine, CheckCircle2, Folder, FolderOpen, ChevronRight, LayoutGrid, List, Building2, UserRound,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

type Doc = Record<string, unknown>;

const COMPANY = 'Company documents & policies';
const MINE = 'My documents';

export function EmployeeDocumentsPage() {
  const { user } = useAuth();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('all');
  const [view, setView] = useState<'folders' | 'table'>('folders');
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [acceptDoc, setAcceptDoc] = useState<Doc | null>(null);
  const [typedName, setTypedName] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [files, setFiles] = useState<FileList | null>(null);
  const [form, setForm] = useState({ title: '', categoryId: '', notes: '', expiryDate: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [dRes, cRes] = await Promise.all([
        apiFetch<{ documents: Doc[] }>('/api/documents/me'),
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
      setSuccess('Document uploaded. It is private to you and your admins until they verify it.');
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

  const docYear = (d: Doc) => String(d.document_date || d.created_at || '').slice(0, 4) || 'Unknown year';
  const ownerOf = (d: Doc) => (d.owner_employee_id ? MINE : COMPANY);
  /** Documents the employee uploaded themselves are evidence, not something to accept. */
  const uploadedByMe = (d: Doc) => user != null && Number(d.uploaded_by_user_id) === user.userId;
  const years = Array.from(new Set(docs.map(docYear))).sort().reverse();
  const visibleDocs = docs.filter((d) => {
    if (yearFilter !== 'all' && docYear(d) !== yearFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [d.title, d.original_filename, d.category_name, d.folder_name, docYear(d)]
      .some((v) => String(v ?? '').toLowerCase().includes(q));
  });
  const toAccept = docs.filter((d) => !d.accepted_at && !uploadedByMe(d)).length;

  // Folder tree: Company / Mine -> Year -> Type folder
  const folderTree = new Map<string, Map<string, Map<string, Doc[]>>>();
  for (const owner of [COMPANY, MINE]) folderTree.set(owner, new Map());
  for (const d of visibleDocs) {
    const byYear = folderTree.get(ownerOf(d))!;
    const year = docYear(d);
    const folder = String(d.category_name || d.folder_name || 'General');
    if (!byYear.has(year)) byYear.set(year, new Map());
    const byFolder = byYear.get(year)!;
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder)!.push(d);
  }
  const toggleFolder = (key: string) => setOpenFolders((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  const isOpen = (key: string) => openFolders[key] ?? true;
  const countIn = (byYear: Map<string, Map<string, Doc[]>>) =>
    Array.from(byYear.values()).reduce((n, byFolder) => n + Array.from(byFolder.values()).reduce((m, arr) => m + arr.length, 0), 0);

  const acceptControl = (d: Doc) => {
    if (uploadedByMe(d)) return null;
    if (d.accepted_at) {
      return (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" /> Accepted {formatUkDate(String(d.accepted_at))}
        </span>
      );
    }
    return (
      <button type="button" onClick={() => { setAcceptDoc(d); setTypedName(''); setConfirmed(false); }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-700 whitespace-nowrap">
        <PenLine className="w-3.5 h-3.5" /> Read & accept
      </button>
    );
  };

  const docRow = (d: Doc) => (
    <div key={String(d.id)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-slate-50">
      <div className="min-w-0">
        <div className="text-sm font-medium text-slate-900 truncate">{String(d.title)}</div>
        <div className="text-xs text-slate-500 truncate">
          {String(d.original_filename)} • {formatUkDate(String(d.document_date || d.created_at || ''))}
          {d.expiry_date ? ` • Expires ${formatUkDate(String(d.expiry_date))}` : ''}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {uploadedByMe(d) && <StatusBadge status={String(d.verification_status)} />}
        {acceptControl(d)}
        <a href={`/api/documents/${d.id}/download`} aria-label={`Download ${String(d.title)}`} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"><Download className="w-4 h-4" /></a>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="My documents"
        subtitle="Your contracts, company policies and the documents you’ve uploaded, organised in folders by year and type."
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Upload className="w-4 h-4" /> Upload a document
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      {toAccept > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <PenLine className="w-4 h-4 shrink-0" />
          {toAccept} document{toAccept === 1 ? '' : 's'} need{toAccept === 1 ? 's' : ''} you to read and accept {toAccept === 1 ? 'it' : 'them'}.
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search documents, years..." aria-label="Search documents" className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72 bg-white" />
        <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} aria-label="Filter by document year" className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="all">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Document view">
          <button type="button" aria-pressed={view === 'folders'} onClick={() => setView('folders')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${view === 'folders' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}><LayoutGrid className="w-3.5 h-3.5" /> Folders</button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${view === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}><List className="w-3.5 h-3.5" /> Table</button>
        </div>
      </div>

      {loading ? <LoadingSpinner /> : docs.length > 0 && visibleDocs.length === 0 ? (
        <EmptyState title="No documents match your search" description="Try a different word or choose All years." />
      ) : view === 'folders' ? (
        <div className="space-y-3">
          {Array.from(folderTree.entries()).map(([owner, byYear]) => {
            const OwnerIcon = owner === COMPANY ? Building2 : UserRound;
            const total = countIn(byYear);
            return (
              <section key={owner} className="card shadow-xs overflow-hidden" aria-label={owner}>
                <button type="button" onClick={() => toggleFolder(owner)} aria-expanded={isOpen(owner)} className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-slate-50">
                  <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${isOpen(owner) ? 'rotate-90' : ''}`} />
                  {isOpen(owner) ? <FolderOpen className="w-5 h-5 text-amber-500" /> : <Folder className="w-5 h-5 text-amber-500" />}
                  <span className="text-sm font-semibold text-slate-900">{owner}</span>
                  <OwnerIcon className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span className="text-xs text-slate-500">{total} document{total === 1 ? '' : 's'}</span>
                </button>
                {isOpen(owner) && (
                  <div className="px-3 pb-3 space-y-2">
                    {total === 0 ? (
                      <p className="px-3 py-3 text-sm text-slate-500">
                        {owner === COMPANY
                          ? 'Nothing shared by your company yet. Policies and handbooks appear here when your admin publishes them.'
                          : <>Nothing here yet. Your contract appears here once your admin uploads it, and you can <button type="button" onClick={() => setUploadOpen(true)} className="font-semibold text-blue-600 hover:underline">upload a document</button> such as a passport, visa or certificate.</>}
                      </p>
                    ) : Array.from(byYear.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([year, byFolder]) => (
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
                                <div className="flex items-center gap-1.5 px-2 pt-1.5 text-xs font-semibold text-slate-500">
                                  <Folder className="w-3.5 h-3.5 text-slate-400" /> {folder} <span className="font-normal">({items.length})</span>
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
            );
          })}
        </div>
      ) : docs.length === 0 ? (
        <EmptyState title="No documents yet" description="Your contract and company policies appear here once your admin adds them. You can upload your own documents too." />
      ) : (
        <div className="card overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Folder</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Acceptance</th>
                  <th className="px-4 py-3 font-medium text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleDocs.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(d.title)}</div>
                      <div className="text-xs text-slate-500">{String(d.original_filename)} • {formatUkDate(String(d.document_date || d.created_at || ''))}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{ownerOf(d) === COMPANY ? 'Company' : 'Mine'} / {docYear(d)} / {String(d.category_name || d.folder_name || 'General')}</td>
                    <td className="px-4 py-3">
                      {uploadedByMe(d) ? (
                        <>
                          <StatusBadge status={String(d.verification_status)} />
                          {d.verified_at ? <div className="text-[11px] text-slate-400 mt-0.5">{formatDateTime(String(d.verified_at))}</div> : null}
                        </>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3">{acceptControl(d) ?? <span className="text-slate-400">—</span>}</td>
                    <td className="px-4 py-3 text-right">
                      <a href={`/api/documents/${d.id}/download`} className="inline-flex items-center gap-1 text-blue-600 font-medium hover:underline">
                        <Download className="w-4 h-4" /> Download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload a document">
        <form onSubmit={handleUpload} className="space-y-3">
          <p className="text-sm text-slate-500">Only you and your company admins can see it. An admin will check and verify it.</p>
          <div>
            <label htmlFor="doc-title" className="label">What is it?</label>
            <input id="doc-title" required placeholder="e.g. Passport, Visa, First aid certificate" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input" />
          </div>
          <div>
            <label htmlFor="doc-type" className="label">Type (folder)</label>
            <select id="doc-type" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="input bg-white">
              <option value="">General</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="doc-expiry" className="label">Expiry date (if it has one)</label>
            <input id="doc-expiry" type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="input" />
          </div>
          <div>
            <label htmlFor="doc-notes" className="label">Note for your admin (optional)</label>
            <textarea id="doc-notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="input" />
          </div>
          <div>
            <label htmlFor="doc-files" className="label">File</label>
            <input id="doc-files" type="file" multiple required onChange={(e) => setFiles(e.target.files)} className="w-full text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Upload</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(acceptDoc)} onClose={() => setAcceptDoc(null)} title="Accept document">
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
              <label className="label" htmlFor="typed-name">Type your full name</label>
              <input id="typed-name" required value={typedName} onChange={(e) => setTypedName(e.target.value)}
                placeholder="e.g. Jane Smith" className="input" />
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-600">
              <input type="checkbox" required checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
              I confirm I have read and accept this document. I understand this records my typed-name
              acceptance with the date, time and IP address for the company audit trail.
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAcceptDoc(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={!confirmed || typedName.trim().length < 2}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50">
                Accept document
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
