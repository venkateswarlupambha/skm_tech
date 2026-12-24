import React, { useEffect, useState } from 'react';
import { Send, Lock, ArrowUpCircle } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';

export function AdminSupportPage() {
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<{ ticket: Record<string, unknown>; messages: Array<Record<string, unknown>> } | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [escalating, setEscalating] = useState(false);

  const loadTickets = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ tickets: Array<Record<string, unknown>> }>(`/api/comms/support?${qs.toString()}`);
      setTickets(res.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tickets');
    } finally {
      setLoading(false);
    }
  };

  const openTicket = async (id: number) => {
    const res = await apiFetch<{ ticket: Record<string, unknown>; messages: Array<Record<string, unknown>> }>(`/api/comms/support/${id}`);
    setSelected(res);
  };

  useEffect(() => {
    loadTickets();
  }, [statusFilter]);

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    const fd = new FormData();
    fd.append('message', replyText);
    fd.append('isInternalNote', String(isInternal));
    if (attachment) fd.append('attachment', attachment);
    await apiFetch(`/api/comms/support/${selected.ticket.id}/reply`, { method: 'POST', body: fd });
    setReplyText('');
    setAttachment(null);
    setIsInternal(false);
    await openTicket(Number(selected.ticket.id));
    await loadTickets();
  };

  const escalate = async () => {
    if (!selected) return;
    if (!window.confirm('Escalate this ticket to Teamware support? The conversation (not internal notes) will be shared with the Teamware team.')) return;
    setEscalating(true); setError(null);
    try {
      const res = await apiFetch<{ ticket: { ticketNumber: string } }>(
        `/api/support/escalate/${selected.ticket.id}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice(`Escalated to Teamware support as ${res.ticket.ticketNumber}. Replies will appear under Contact Teamware support.`);
      await openTicket(Number(selected.ticket.id));
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not escalate ticket');
    } finally { setEscalating(false); }
  };

  const updateStatus = async (status: string) => {
    if (!selected) return;
    await apiFetch(`/api/comms/support/${selected.ticket.id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    await openTicket(Number(selected.ticket.id));
    await loadTickets();
  };

  return (
    <div>
      <PageHeader title="Support inbox" subtitle="Your employees' tickets come to you here. If it is a Teamware app issue, escalate it to Teamware support." />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={notice} onDismiss={() => setNotice(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-4 shadow-xs space-y-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadTickets()}
            placeholder="Search tickets..."
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting_for_admin">Waiting for Admin</option>
            <option value="waiting_for_employee">Waiting for Employee</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>

          {loading ? <LoadingSpinner /> : tickets.length === 0 ? <EmptyState title="No tickets found" /> : (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {tickets.map((t) => (
                <button
                  key={String(t.id)}
                  type="button"
                  onClick={() => openTicket(Number(t.id))}
                  className={`w-full text-left py-3 px-2 rounded-lg hover:bg-slate-50 ${
                    selected?.ticket.id === t.id ? 'bg-blue-50/70' : ''
                  }`}
                >
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-mono font-semibold text-blue-700">{String(t.ticket_number)}</span>
                    <StatusBadge status={String(t.status)} />
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-1 truncate">{String(t.subject)}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{String(t.employee_name)} • {String(t.category)}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 card p-5 shadow-xs">
          {!selected ? (
            <EmptyState title="Select a support ticket" description="Choose a ticket on the left to view conversation history and reply." />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{String(selected.ticket.subject)}</h3>
                  <p className="text-xs text-slate-500">
                    {String(selected.ticket.ticket_number)} • {String(selected.ticket.employee_name)} ({String(selected.ticket.employee_code)})
                  </p>
                </div>
                {selected.ticket.escalated_platform_ticket_id ? (
                  <span className="text-xs font-medium text-indigo-700">Escalated to Teamware support</span>
                ) : (
                  <button type="button" onClick={escalate} disabled={escalating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 text-indigo-700 text-xs font-semibold hover:bg-indigo-50 disabled:opacity-60">
                    <ArrowUpCircle className="w-3.5 h-3.5" /> Escalate to Teamware support
                  </button>
                )}
                <select
                  value={String(selected.ticket.status)}
                  onChange={(e) => updateStatus(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium bg-white"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="waiting_for_employee">Waiting for Employee</option>
                  <option value="waiting_for_admin">Waiting for Admin</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                {selected.messages.map((m) => (
                  <div
                    key={String(m.id)}
                    className={`p-3 rounded-xl border text-xs ${
                      Number(m.is_internal_note) === 1
                        ? 'bg-amber-50 border-amber-200'
                        : m.sender_role === 'employee'
                          ? 'bg-slate-50 border-slate-200'
                          : 'bg-blue-50/50 border-blue-200'
                    }`}
                  >
                    <div className="flex justify-between mb-1">
                      <span className="font-semibold text-slate-900">
                        {String(m.sender_name)}
                        {Number(m.is_internal_note) === 1 && (
                          <span className="ml-2 inline-flex items-center gap-1 text-amber-800"><Lock className="w-3 h-3" /> Internal Note</span>
                        )}
                      </span>
                      <span className="text-slate-400">{formatDateTime(String(m.created_at))}</span>
                    </div>
                    <p className="text-slate-700 whitespace-pre-wrap">{String(m.message)}</p>
                    {m.attachment_path ? (
                      <a href={`/api/comms/support/message/${m.id}/attachment`} className="text-blue-600 hover:underline mt-1 inline-block">
                        Attachment: {String(m.attachment_name)}
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>

              <form onSubmit={sendReply} className="space-y-2.5 pt-3 border-t border-slate-200">
                <textarea
                  required
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write reply or internal admin note..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-1.5 text-xs text-amber-800 font-medium">
                      <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                      Internal Note (hidden from employee)
                    </label>
                    <input type="file" onChange={(e) => setAttachment(e.target.files?.[0] || null)} className="text-xs" />
                  </div>
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                    <Send className="w-3.5 h-3.5" /> Send
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
