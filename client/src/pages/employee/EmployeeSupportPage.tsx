import React, { useEffect, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';

export function EmployeeSupportPage({
  title = 'Message your company admin',
  subtitle = 'Your company owner/admin will see this — not Teamware support. Attach files and track progress here.',
}: { title?: string; subtitle?: string } = {}) {
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<{ ticket: Record<string, unknown>; messages: Array<Record<string, unknown>> } | null>(null);
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ category: 'General', subject: '', priority: 'medium', message: '' });
  const [createFile, setCreateFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ tickets: Array<Record<string, unknown>> }>('/api/comms/support');
      setTickets(res.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  };

  const openTicket = async (id: number) => {
    const res = await apiFetch<{ ticket: Record<string, unknown>; messages: Array<Record<string, unknown>> }>(`/api/comms/support/${id}`);
    setSelected(res);
  };

  useEffect(() => {
    load();
  }, []);

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('category', form.category);
    fd.append('subject', form.subject);
    fd.append('priority', form.priority);
    fd.append('message', form.message);
    if (createFile) fd.append('attachment', createFile);
    const res = await apiFetch<{ id: number }>('/api/comms/support', { method: 'POST', body: fd });
    setCreateOpen(false);
    setForm({ category: 'General', subject: '', priority: 'medium', message: '' });
    setCreateFile(null);
    await load();
    await openTicket(res.id);
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    const fd = new FormData();
    fd.append('message', replyText);
    if (replyFile) fd.append('attachment', replyFile);
    await apiFetch(`/api/comms/support/${selected.ticket.id}/reply`, { method: 'POST', body: fd });
    setReplyText('');
    setReplyFile(null);
    await openTicket(Number(selected.ticket.id));
    await load();
  };

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> New Ticket
          </button>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-4 shadow-xs">
          {loading ? <LoadingSpinner /> : tickets.length === 0 ? <EmptyState title="No support tickets" /> : (
            <div className="divide-y divide-slate-100">
              {tickets.filter((t)=>{const q=search.toLowerCase().trim(); return !q||[t.ticket_number,t.subject,t.status,t.priority,t.category].some(v=>String(v??"").toLowerCase().includes(q));}).map((t) => (
                <button
                  key={String(t.id)}
                  type="button"
                  onClick={() => openTicket(Number(t.id))}
                  className={`w-full text-left py-3 px-2 rounded-lg hover:bg-slate-50 ${selected?.ticket.id === t.id ? 'bg-blue-50/70' : ''}`}
                >
                  <div className="flex justify-between text-xs">
                    <span className="font-mono font-semibold text-blue-700">{String(t.ticket_number)}</span>
                    <StatusBadge status={String(t.status)} />
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-1">{String(t.subject)}</div>
                  <div className="text-[11px] text-slate-500">{String(t.category)}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 card p-5 shadow-xs">
          {!selected ? <EmptyState title="Select a ticket" description="Choose a ticket or create a new one." /> : (
            <div className="space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-semibold">{String(selected.ticket.subject)}</h3>
                  <p className="text-xs text-slate-500">{String(selected.ticket.ticket_number)} • {String(selected.ticket.category)}</p>
                </div>
                <StatusBadge status={String(selected.ticket.status)} />
              </div>

              <div className="space-y-3 max-h-[360px] overflow-y-auto">
                {selected.messages.map((m) => (
                  <div key={String(m.id)} className={`p-3 rounded-xl border text-xs ${m.sender_role === 'employee' ? 'bg-slate-50 border-slate-200' : 'bg-blue-50/50 border-blue-200'}`}>
                    <div className="flex justify-between mb-1">
                      <strong>{String(m.sender_name)}</strong>
                      <span className="text-slate-400">{formatDateTime(String(m.created_at))}</span>
                    </div>
                    <p className="text-slate-700 whitespace-pre-wrap">{String(m.message)}</p>
                    {m.attachment_path ? <a href={`/api/comms/support/message/${m.id}/attachment`} className="text-blue-600 hover:underline mt-1 inline-block">Attachment: {String(m.attachment_name)}</a> : null}
                  </div>
                ))}
              </div>

              <form onSubmit={sendReply} className="space-y-2.5 pt-3 border-t border-slate-200">
                <textarea required rows={3} placeholder="Write your reply..." value={replyText} onChange={(e) => setReplyText(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                <div className="flex justify-between items-center">
                  <input type="file" onChange={(e) => setReplyFile(e.target.files?.[0] || null)} className="text-xs" />
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                    <Send className="w-3.5 h-3.5" /> Reply
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Support Ticket">
        <form onSubmit={createTicket} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="General">General</option>
              <option value="Payroll & Payslips">Payroll & Payslips</option>
              <option value="Attendance & Rota">Attendance & Rota</option>
              <option value="Leave & Holidays">Leave & Holidays</option>
              <option value="Documents & Verification">Documents & Verification</option>
              <option value="IT & Access">IT & Access</option>
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <input required placeholder="Subject *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <textarea required rows={4} placeholder="Describe your issue..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="file" onChange={(e) => setCreateFile(e.target.files?.[0] || null)} className="text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit Ticket</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
