import React, { useCallback, useEffect, useState } from 'react';
import { Bug, LifeBuoy, Lock, Paperclip, Search, Send } from 'lucide-react';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';
import { PRODUCT_NAME } from '../../config/brand';
import {
  CATEGORY_LABELS, PRIORITY_LABELS, STATUS_LABELS, SupportMessage, SupportTicket,
} from './supportShared';

interface CompanySnapshot {
  id: number; name: string; plan: string; seats: number; seatsUsed: number;
  employeeLimit: number | null; subscriptionStatus: string;
  trialEndsAt: string | null; currentPeriodEnd: string | null;
  status: string; createdAt: string;
}

interface ErrorRow {
  id: number; source: string; message: string; stackHash: string; stackSample: string;
  companyName: string | null; pageUrl: string; occurrenceCount: number;
  firstSeenAt: string; lastSeenAt: string;
}

/**
 * Platform/vendor support console. Visible only to PLATFORM_ADMIN_EMAILS
 * allowlisted users (enforced server-side on every endpoint).
 */
export function PlatformConsolePage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<'tickets' | 'errors'>('tickets');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [companies, setCompanies] = useState<Array<{ id: number; name: string }>>([]);
  const [filters, setFilters] = useState({ status: 'all', priority: 'all', companyId: '', search: '' });
  const [selected, setSelected] = useState<{ ticket: SupportTicket; messages: SupportMessage[]; company: CompanySnapshot } | null>(null);
  const [reply, setReply] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<ErrorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    const params = new URLSearchParams();
    if (filters.status !== 'all') params.set('status', filters.status);
    if (filters.priority !== 'all') params.set('priority', filters.priority);
    if (filters.companyId) params.set('companyId', filters.companyId);
    if (filters.search.trim()) params.set('search', filters.search.trim());
    const res = await apiFetch<{ tickets: SupportTicket[]; companies: Array<{ id: number; name: string }> }>(
      `/api/platform/tickets?${params.toString()}`
    );
    setTickets(res.tickets);
    setCompanies(res.companies);
  }, [filters]);

  useEffect(() => {
    void (async () => {
      try {
        const me = await apiFetch<{ isPlatformAdmin: boolean }>('/api/platform/me');
        setAllowed(me.isPlatformAdmin);
        if (me.isPlatformAdmin) await loadTickets();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load support console');
      } finally { setLoading(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (allowed && tab === 'tickets') {
      const t = setTimeout(() => { void loadTickets().catch((e) => setError(e.message)); }, 250);
      return () => clearTimeout(t);
    }
  }, [allowed, tab, loadTickets]);

  useEffect(() => {
    if (allowed && tab === 'errors') {
      void apiFetch<{ errors: ErrorRow[] }>('/api/platform/errors')
        .then((res) => setErrors(res.errors))
        .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load errors'));
    }
  }, [allowed, tab]);

  const openTicket = async (id: number) => {
    setError(null);
    try {
      const res = await apiFetch<{ ticket: SupportTicket; messages: SupportMessage[]; company: CompanySnapshot }>(
        `/api/platform/tickets/${id}`
      );
      setSelected(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open ticket');
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    setBusy(true); setError(null);
    try {
      const fd = new FormData();
      fd.append('message', reply);
      fd.append('internalNote', String(internalNote));
      if (replyFile) fd.append('attachment', replyFile);
      await apiFetch(`/api/platform/tickets/${selected.ticket.id}/messages`, { method: 'POST', body: fd });
      setReply(''); setReplyFile(null); setInternalNote(false);
      await loadTickets();
      await openTicket(selected.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send');
    } finally { setBusy(false); }
  };

  const updateTicket = async (patch: { status?: string; priority?: string }) => {
    if (!selected) return;
    setBusy(true); setError(null);
    try {
      await apiFetch(`/api/platform/tickets/${selected.ticket.id}`, {
        method: 'PATCH', body: JSON.stringify(patch),
      });
      await loadTickets();
      await openTicket(selected.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update ticket');
    } finally { setBusy(false); }
  };

  if (loading) return <LoadingSpinner />;
  if (!allowed) {
    return (
      <div className="space-y-5">
        <PageHeader title={`${PRODUCT_NAME} support console`} />
        <EmptyState title="Platform admin access required"
          description="This console is only for the product owner. Add your email to PLATFORM_ADMIN_EMAILS in the hosting environment to enable it." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${PRODUCT_NAME} support console`}
        subtitle="Every customer company's tickets and app errors, in one place. Views and replies are audit-logged."
      />
      <AlertBanner type="error" message={error} />
      <div className="flex gap-2">
        <button className={tab === 'tickets' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('tickets')}>
          <LifeBuoy size={16} /> Customer tickets
        </button>
        <button className={tab === 'errors' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('errors')}>
          <Bug size={16} /> Errors
        </button>
      </div>

      {tab === 'errors' ? (
        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Recent app errors</h2>
          <p className="mb-4 text-xs text-slate-500">
            Deduplicated client + server errors (no payloads or secrets stored).
            For full tracing later, Sentry can be added as an optional integration.
          </p>
          {errors.length === 0 ? (
            <EmptyState title="No errors recorded" description="Client and server errors will appear here automatically." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Error</th><th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Company</th><th className="py-2 pr-3">Page</th>
                  <th className="py-2 pr-3">Count</th><th className="py-2">Last seen</th>
                </tr></thead>
                <tbody>
                  {errors.map((e) => (
                    <tr key={e.id} className="border-b border-slate-100 align-top">
                      <td className="py-2 pr-3">
                        <div className="font-medium text-slate-900">{e.message}</div>
                        {e.stackSample && <pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap text-[11px] text-slate-500">{e.stackSample}</pre>}
                      </td>
                      <td className="py-2 pr-3 capitalize">{e.source}</td>
                      <td className="py-2 pr-3">{e.companyName || '—'}</td>
                      <td className="max-w-[220px] truncate py-2 pr-3" title={e.pageUrl}>{e.pageUrl || '—'}</td>
                      <td className="py-2 pr-3">{e.occurrenceCount}</td>
                      <td className="py-2">{formatDateTime(e.lastSeenAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
          <section className="card p-4">
            <div className="mb-3 space-y-2">
              <label className="relative block">
                <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
                <input className="pl-8" placeholder="Search subject, ticket no, company…"
                  value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                  <option value="all">All statuses</option>
                  {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l === 'Waiting on you' ? 'Waiting on customer' : l}</option>)}
                </select>
                <select value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
                  <option value="all">All priorities</option>
                  {Object.entries(PRIORITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <select value={filters.companyId} onChange={(e) => setFilters({ ...filters, companyId: e.target.value })}>
                  <option value="">All companies</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            {tickets.length === 0 ? (
              <EmptyState title="No tickets match" description="Customer support tickets will appear here." />
            ) : (
              <ul className="space-y-2">
                {tickets.map((t) => (
                  <li key={t.id}>
                    <button onClick={() => void openTicket(t.id)}
                      className={`w-full rounded-xl border p-3 text-left transition hover:border-indigo-300 ${selected?.ticket.id === t.id ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500">{t.ticketNumber}</span>
                        <StatusBadge status={t.status} label={t.status === 'waiting_on_customer' ? 'Waiting on customer' : STATUS_LABELS[t.status] || t.status} />
                      </div>
                      <div className="mt-1 font-medium text-slate-900">{t.subject}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        {t.companyName} · {t.createdByName} · {PRIORITY_LABELS[t.priority] || t.priority} · {formatDateTime(t.updatedAt)}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            {selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">{selected.ticket.subject}</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {selected.ticket.ticketNumber} · {selected.ticket.companyName} · raised by{' '}
                      {selected.ticket.createdByName} ({selected.ticket.createdByEmail}) ·{' '}
                      {CATEGORY_LABELS[selected.ticket.category] || selected.ticket.category}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Opened {formatDateTime(selected.ticket.createdAt)}
                      {selected.ticket.firstResponseAt && <> · first response {formatDateTime(selected.ticket.firstResponseAt)}</>}
                      {selected.ticket.resolvedAt && <> · resolved {formatDateTime(selected.ticket.resolvedAt)}</>}
                    </p>
                    {(selected.ticket.pageUrl || selected.ticket.browser) && (
                      <p className="mt-1 break-all text-xs text-slate-500">
                        Page: {selected.ticket.pageUrl || '—'} · App v{selected.ticket.appVersion || '?'} · {selected.ticket.browser}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <select aria-label="Status" value={selected.ticket.status} disabled={busy}
                      onChange={(e) => void updateTicket({ status: e.target.value })}>
                      {Object.entries(STATUS_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>{l === 'Waiting on you' ? 'Waiting on customer' : l}</option>
                      ))}
                    </select>
                    <select aria-label="Priority" value={selected.ticket.priority} disabled={busy}
                      onChange={(e) => void updateTicket({ priority: e.target.value })}>
                      {Object.entries(PRIORITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 p-3 text-sm">
                  <span className="font-semibold">{selected.company.name}</span>{' '}
                  <span className="text-slate-600">
                    · {selected.company.plan} plan · {selected.company.subscriptionStatus}
                    {selected.company.trialEndsAt && <> · trial ends {formatUkDate(selected.company.trialEndsAt)}</>}
                    {' '}· {selected.company.seatsUsed} active employees
                    {selected.company.employeeLimit != null && <> (limit {selected.company.employeeLimit})</>}
                    {' '}· customer since {formatUkDate(selected.company.createdAt)}
                  </span>
                </div>

                <div className="space-y-3">
                  {selected.messages.map((m) => (
                    <article key={m.id}
                      className={`rounded-xl border p-3 ${m.isInternalNote ? 'border-amber-300 bg-amber-50' : m.senderKind === 'platform' ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200'}`}>
                      <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                        {m.isInternalNote && <Lock size={12} />}
                        {m.isInternalNote ? 'Internal note (customer cannot see this)' : m.senderKind === 'platform' ? `${PRODUCT_NAME} support` : m.senderName || 'Customer'}
                        {' '}· {formatDateTime(m.createdAt)}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{m.message}</p>
                      {m.hasAttachment && (
                        <a className="mt-2 inline-flex items-center gap-1 text-sm text-indigo-700 underline"
                          href={`/api/platform/tickets/${selected.ticket.id}/messages/${m.id}/attachment`} target="_blank" rel="noreferrer">
                          <Paperclip size={14} /> {m.attachmentName || 'Attachment'}
                        </a>
                      )}
                    </article>
                  ))}
                </div>

                <form onSubmit={sendReply} className="space-y-3 border-t border-slate-100 pt-4">
                  <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)}
                    placeholder={internalNote ? 'Internal note — only the support team sees this…' : 'Reply to the customer (also sent by email)…'}
                    required maxLength={10000} />
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={internalNote} onChange={(e) => setInternalNote(e.target.checked)} />
                      Internal note
                    </label>
                    <input type="file" accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log"
                      onChange={(e) => setReplyFile(e.target.files?.[0] || null)} />
                    <button className="btn-primary" disabled={busy}>
                      <Send size={16} /> {internalNote ? 'Save note' : 'Send reply'}
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <EmptyState title="Select a ticket" description="Full thread, company snapshot and reply tools appear here." />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
