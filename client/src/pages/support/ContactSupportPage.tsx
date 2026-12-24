import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Paperclip, Plus, Send } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';
import { APP_VERSION, PRODUCT_NAME } from '../../config/brand';
import { useAuth } from '../../context/AuthContext';
import { EmployeeSupportPage } from '../employee/EmployeeSupportPage';
import {
  CATEGORY_LABELS, PRIORITY_LABELS, STATUS_LABELS, SupportMessage, SupportTicket,
} from './supportShared';

/**
 * "Contact support": any signed-in user messages the Teamware product team.
 * Separate from the internal "Ask for help" (employee -> own company admin).
 */
export function ContactSupportPage() {
  const { isOwnerOrAdmin, user } = useAuth();
  // Two-level routing: employees/managers message their own company
  // owner/admin (internal support); only owners/admins contact Teamware.
  if (!user) return <LoadingSpinner />;
  if (!isOwnerOrAdmin) {
    return <EmployeeSupportPage />;
  }
  return <PlatformContactSupportPage />;
}

function PlatformContactSupportPage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selected, setSelected] = useState<{ ticket: SupportTicket; messages: SupportMessage[] } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ subject: '', category: 'general', priority: 'normal', description: '' });
  const [file, setFile] = useState<File | null>(null);
  const [reply, setReply] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ tickets: SupportTicket[] }>('/api/support/tickets');
      setTickets(res.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openTicket = async (id: number) => {
    setError(null);
    try {
      const res = await apiFetch<{ ticket: SupportTicket; messages: SupportMessage[] }>(`/api/support/tickets/${id}`);
      setSelected(res);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open ticket');
    }
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const fd = new FormData();
      fd.append('subject', form.subject);
      fd.append('category', form.category);
      fd.append('priority', form.priority);
      fd.append('description', form.description);
      fd.append('pageUrl', window.location.href);
      fd.append('browser', navigator.userAgent);
      fd.append('appVersion', APP_VERSION);
      if (file) fd.append('attachment', file);
      const res = await apiFetch<{ ticket: { id: number; ticketNumber: string } }>('/api/support/tickets', {
        method: 'POST', body: fd,
      });
      setForm({ subject: '', category: 'general', priority: 'normal', description: '' });
      setFile(null);
      setNotice(`Thanks — ticket ${res.ticket.ticketNumber} is with the ${PRODUCT_NAME} support team. Replies appear here and by email.`);
      await load();
      await openTicket(res.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your message');
    } finally { setBusy(false); }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    setBusy(true); setError(null);
    try {
      const fd = new FormData();
      fd.append('message', reply);
      if (replyFile) fd.append('attachment', replyFile);
      await apiFetch(`/api/support/tickets/${selected.ticket.id}/messages`, { method: 'POST', body: fd });
      setReply(''); setReplyFile(null);
      await load();
      await openTicket(selected.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reply');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Contact ${PRODUCT_NAME} support`}
        subtitle={`Owners/admins: message the ${PRODUCT_NAME} team about billing, bugs or how-to questions. Your employees' tickets go to you in the Support inbox — escalate app issues to us from there.`}
        actions={
          <button className="btn-primary" onClick={() => { setShowForm(true); setSelected(null); }}>
            <Plus size={16} /> New support ticket
          </button>
        }
      />
      <AlertBanner type="error" message={error} />
      <AlertBanner type="success" message={notice} />

      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        <section className="card p-4">
          <h2 className="mb-3 font-semibold">Your company's tickets</h2>
          {loading ? <LoadingSpinner /> : tickets.length === 0 ? (
            <EmptyState title="No tickets yet"
              description="When you contact support, the conversation will show here." />
          ) : (
            <ul className="space-y-2">
              {tickets.map((t) => (
                <li key={t.id}>
                  <button
                    onClick={() => void openTicket(t.id)}
                    className={`w-full rounded-xl border p-3 text-left transition hover:border-indigo-300 ${selected?.ticket.id === t.id ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-500">{t.ticketNumber}</span>
                      <StatusBadge status={STATUS_LABELS[t.status] || t.status} />
                    </div>
                    <div className="mt-1 font-medium text-slate-900">{t.subject}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {CATEGORY_LABELS[t.category] || t.category} · {PRIORITY_LABELS[t.priority] || t.priority} · updated {formatDateTime(t.updatedAt)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5">
          {showForm ? (
            <form onSubmit={createTicket} className="space-y-4">
              <h2 className="font-semibold">How can we help?</h2>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Subject</span>
                <input required maxLength={200} value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder="e.g. Payslip upload fails for one employee" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Category</span>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Priority</span>
                  <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                    {Object.entries(PRIORITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Describe the problem</span>
                <textarea required rows={6} maxLength={10000} value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="What were you doing, what did you expect, and what happened instead?" />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Screenshot or file (optional, max 5 MB)</span>
                <input type="file" accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log"
                  onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </label>
              <p className="text-xs text-slate-500">
                We automatically include your company, name, role, the page you are on and your browser,
                so support can help faster. Please don't attach passwords or other secrets.
              </p>
              <div className="flex gap-2">
                <button className="btn-primary" disabled={busy}><Send size={16} /> Send to support</button>
                <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              </div>
            </form>
          ) : selected ? (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{selected.ticket.subject}</h2>
                  <StatusBadge status={STATUS_LABELS[selected.ticket.status] || selected.ticket.status} />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {selected.ticket.ticketNumber} · {CATEGORY_LABELS[selected.ticket.category] || selected.ticket.category} ·{' '}
                  {PRIORITY_LABELS[selected.ticket.priority] || selected.ticket.priority} priority · opened {formatDateTime(selected.ticket.createdAt)}
                </p>
              </div>
              <div className="space-y-3">
                {selected.messages.map((m) => (
                  <article key={m.id}
                    className={`rounded-xl border p-3 ${m.senderKind === 'platform' ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200'}`}>
                    <div className="text-xs font-semibold text-slate-600">
                      {m.senderKind === 'platform' ? `${PRODUCT_NAME} support` : m.senderName || 'You'} · {formatDateTime(m.createdAt)}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{m.message}</p>
                    {m.hasAttachment && (
                      <a className="mt-2 inline-flex items-center gap-1 text-sm text-indigo-700 underline"
                        href={`/api/support/tickets/${selected.ticket.id}/messages/${m.id}/attachment`} target="_blank" rel="noreferrer">
                        <Paperclip size={14} /> {m.attachmentName || 'Attachment'}
                      </a>
                    )}
                  </article>
                ))}
              </div>
              <form onSubmit={sendReply} className="space-y-3 border-t border-slate-100 pt-4">
                <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)}
                  placeholder="Reply to support…" required maxLength={10000} />
                <div className="flex flex-wrap items-center gap-3">
                  <input type="file" accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log"
                    onChange={(e) => setReplyFile(e.target.files?.[0] || null)} />
                  <button className="btn-primary" disabled={busy}><Send size={16} /> Send reply</button>
                </div>
              </form>
            </div>
          ) : (
            <EmptyState title="Select a ticket or start a new one"
              description="Replies from the support team appear here, and we email you too." />
          )}
        </section>
      </div>
    </div>
  );
}
