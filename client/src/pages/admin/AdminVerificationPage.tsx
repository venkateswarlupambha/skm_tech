import React, { useEffect, useState } from 'react';
import { ShieldCheck, History, Download } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function AdminVerificationPage() {
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [reviewDoc, setReviewDoc] = useState<Record<string, unknown> | null>(null);
  const [historyDoc, setHistoryDoc] = useState<{ title: string; items: Array<Record<string, unknown>> } | null>(null);
  const [form, setForm] = useState({ status: 'verified', verificationSource: 'Manual Admin Review', notes: '', expiryDate: '' });

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('verificationStatus', statusFilter);
      const res = await apiFetch<{ documents: Array<Record<string, unknown>> }>(`/api/documents?${qs.toString()}`);
      setDocs(res.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load verification queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  const submitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewDoc) return;
    setError(null);
    try {
      await apiFetch(`/api/documents/${reviewDoc.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: form.status,
          verificationSource: form.verificationSource,
          notes: form.notes,
          expiryDate: form.expiryDate || null,
        }),
      });
      setReviewDoc(null);
      setSuccess('Verification status updated and immutable audit trail recorded.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const openHistory = async (d: Record<string, unknown>) => {
    const res = await apiFetch<{ history: Array<Record<string, unknown>> }>(`/api/documents/${d.id}/verification-history`);
    setHistoryDoc({ title: String(d.title), items: res.history });
  };

  return (
    <div>
      <PageHeader
        title="Document Verification Workflow"
        subtitle="Review submitted supporting documents, record official/manual verification source, and preserve verification history"
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>

      <div className="mb-4 flex flex-wrap gap-2">
        {['all', 'submitted', 'pending_review', 'requires_info', 'verified', 'rejected', 'expired'].map((s) => (
          <button key={s} type="button" onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${statusFilter === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {s.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : docs.length === 0 ? <EmptyState title="No documents match filter" /> : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Document & Employee</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Verified Date & Verifier</th>
                  <th className="px-4 py-3">Verification Source</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{String(d.title)}</div>
                      <div className="text-slate-500">{String(d.employee_name || 'Company')} • {String(d.category_name || 'General')}</div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={String(d.verification_status)} /></td>
                    <td className="px-4 py-3">
                      {d.verified_at ? (
                        <div>
                          <div>{formatDateTime(String(d.verified_at))}</div>
                          <div className="text-slate-500">by {String(d.verified_by_name || 'Admin')}</div>
                        </div>
                      ) : 'Not verified'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{String(d.verification_source || '—')}</td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <a href={`/api/documents/${d.id}/download`} className="inline-flex items-center gap-1 text-blue-600 hover:underline"><Download className="w-3.5 h-3.5" /> File</a>
                      <button type="button" onClick={() => openHistory(d)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"><History className="w-3.5 h-3.5" /> History</button>
                      <button
                        type="button"
                        onClick={() => {
                          setReviewDoc(d);
                          setForm({
                            status: 'verified',
                            verificationSource: String(d.verification_source || 'Manual Admin Review'),
                            notes: '',
                            expiryDate: String(d.expiry_date || ''),
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white font-medium"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={Boolean(reviewDoc)} onClose={() => setReviewDoc(null)} title={`Verify Document: ${String(reviewDoc?.title || '')}`}>
        <form onSubmit={submitVerification} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Verification Decision</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="verified">Verified</option>
              <option value="pending_review">Pending Review</option>
              <option value="requires_info">Requires Additional Information</option>
              <option value="rejected">Rejected</option>
              <option value="expired">Expired</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Verification Source *</label>
            <input required value={form.verificationSource} onChange={(e) => setForm({ ...form, verificationSource: e.target.value })} placeholder="e.g. Manual Admin Review / Official Portal Check" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Expiry Date (optional)</label>
            <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Verification Notes</label>
            <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReviewDoc(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Verification</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(historyDoc)} onClose={() => setHistoryDoc(null)} title={`Verification History: ${historyDoc?.title || ''}`}>
        <div className="divide-y divide-slate-100 text-xs">
          {historyDoc?.items.length === 0 ? <p className="text-slate-500">No verification records yet.</p> : historyDoc?.items.map((h) => (
            <div key={String(h.id)} className="py-2.5 space-y-1">
              <div className="flex justify-between">
                <span><StatusBadge status={String(h.previous_status)} /> → <StatusBadge status={String(h.new_status)} /></span>
                <span className="text-slate-400">{formatDateTime(String(h.verified_at))}</span>
              </div>
              <div className="text-slate-700">Verifier: <strong>{String(h.verifier_name)}</strong> • Source: {String(h.verification_source)}</div>
              {h.notes ? <div className="text-slate-500">Notes: {String(h.notes)}</div> : null}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
