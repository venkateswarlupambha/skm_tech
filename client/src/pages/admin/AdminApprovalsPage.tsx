import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CalendarClock, CalendarOff, Check, CheckSquare, Clock, FileCheck2,
  LifeBuoy, Mail, RefreshCw, ShieldAlert, UserPlus, X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, formatDateTime, formatUkDate } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, PageHeader, StatusBadge } from '../../components/UI';

type Row = Record<string, string | number | null>;
interface ApprovalsPayload {
  counts: Record<string, number>;
  total: number;
  items: Record<string, Row[]>;
}

interface ReminderStatus {
  schedulerEnabled: boolean;
  companyEnabled: boolean;
  leadDays: number;
  schedule: string;
  nextRunAt: string | null;
  lastRun: {
    kind: string; triggerSource: string; status: string;
    due: number; sent: number; emailed: number;
    startedAt: string; finishedAt: string | null;
  } | null;
}

const SECTIONS: Array<{
  key: string;
  title: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  link: string;
  linkLabel: string;
  describe: (r: Row) => string;
}> = [
  {
    key: 'leave', title: 'Leave requests', hint: 'Waiting for approval', icon: CalendarOff,
    link: '/leave', linkLabel: 'Review leave',
    describe: (r) => `${r.leave_type} • ${formatUkDate(String(r.start_date))} – ${formatUkDate(String(r.end_date))} (${r.total_days} day(s))`,
  },
  {
    key: 'documents', title: 'Documents to verify', hint: 'Right-to-work and supporting documents', icon: FileCheck2,
    link: '/verification', linkLabel: 'Verify documents',
    describe: (r) => `${r.title}${r.category_name ? ` • ${r.category_name}` : ''} • ${String(r.verification_status).replace(/_/g, ' ')}`,
  },
  {
    key: 'corrections', title: 'Attendance corrections', hint: 'Clock-in/out fixes to review', icon: Clock,
    link: '/attendance', linkLabel: 'Review attendance',
    describe: (r) => `${formatUkDate(String(r.attendance_date))} • ${r.reason}`,
  },
  {
    key: 'swaps', title: 'Shift swap requests', hint: 'Rota changes to approve', icon: RefreshCw,
    link: '/calendar', linkLabel: 'Open rota',
    describe: (r) => `Swap with ${r.target_name || 'anyone'}${r.reason ? ` • ${r.reason}` : ''}`,
  },
  {
    key: 'support', title: 'Support tickets', hint: 'Open employee queries', icon: LifeBuoy,
    link: '/support', linkLabel: 'Open support',
    describe: (r) => `${r.ticket_number} • ${r.subject} (${r.priority})`,
  },
  {
    key: 'overdueTasks', title: 'Overdue tasks', hint: 'Past their due date', icon: CheckSquare,
    link: '/tasks', linkLabel: 'Open tasks',
    describe: (r) => `${r.title} • due ${formatUkDate(String(r.due_date))} (${r.priority})`,
  },
  {
    key: 'onboarding', title: 'Onboarding in progress', hint: 'New starters with checklist items left', icon: UserPlus,
    link: '/hiring', linkLabel: 'Open onboarding',
    describe: (r) => `Started ${formatUkDate(String(r.start_date))} • ${r.pending_items} required item(s) left`,
  },
  {
    key: 'expiries', title: 'Right-to-work / visa / passport expiries', hint: 'Expiring within 90 days — check and re-verify', icon: ShieldAlert,
    link: '/verification', linkLabel: 'Check verification',
    describe: (r) =>
      [
        r.visa_expiry_date ? `Visa (${r.visa_type || 'type not recorded'}) expires ${formatUkDate(String(r.visa_expiry_date))}` : null,
        r.passport_expiry_date ? `Passport expires ${formatUkDate(String(r.passport_expiry_date))}` : null,
        r.right_to_work_status ? `RTW: ${r.right_to_work_status}` : null,
      ].filter(Boolean).join(' • '),
  },
  {
    key: 'probation', title: 'Probation ending soon', hint: 'Probation ends within 30 days (or already passed) — book the review', icon: CalendarClock,
    link: '/people', linkLabel: 'Open employees',
    describe: (r) => `Started ${formatUkDate(String(r.start_date))} • probation ends ${formatUkDate(String(r.probation_end_date))}`,
  },
  {
    key: 'interviews', title: 'Interviews in the next 7 days', hint: 'Scheduled candidate interviews', icon: UserPlus,
    link: '/hiring', linkLabel: 'Open hiring pipeline',
    describe: (r) => `${r.title} • ${r.job_title || ''} • ${String(r.interview_type).replace(/_/g, ' ')} • ${formatDateTime(String(r.scheduled_at))}${r.interviewers ? ` • with ${r.interviewers}` : ''}`,
  },
];

export function AdminApprovalsPage() {
  const [data, setData] = useState<ApprovalsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<Array<{ to: string; subject: string; text: string }>>([]);
  const [reminderStatus, setReminderStatus] = useState<ReminderStatus | null>(null);
  const [reminderPending, setReminderPending] = useState<number | null>(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = (user?.roleName === 'admin' || user?.roleName === 'owner');

  // Inline approve/reject using the existing review endpoints.
  const act = async (sectionKey: string, row: Row, decision: 'approved' | 'rejected') => {
    const id = Number(row.id);
    const key = `${sectionKey}-${id}-${decision}`;
    let notes = '';
    if (decision === 'rejected') {
      notes = window.prompt('Reason for rejection (the employee will see this):') || '';
      if (!notes.trim() && sectionKey === 'documents') {
        setError('A reason is required when rejecting a document.');
        return;
      }
      if (!notes.trim()) return;
    }
    setBusyKey(key); setError(null);
    try {
      if (sectionKey === 'leave') {
        await apiFetch(`/api/leave/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (sectionKey === 'documents') {
        await apiFetch(`/api/documents/${id}/verify`, {
          method: 'POST',
          body: JSON.stringify({ status: decision === 'approved' ? 'verified' : 'rejected', notes, verificationSource: 'Approvals Centre' }),
        });
      } else if (sectionKey === 'corrections') {
        await apiFetch(`/api/attendance/corrections/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reviewNotes: notes }) });
      } else if (sectionKey === 'swaps') {
        await apiFetch(`/api/shifts/swaps/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reviewNotes: notes }) });
      }
      setSuccess(`${decision === 'approved' ? 'Approved' : 'Rejected'} — the employee has been notified.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally { setBusyKey(null); }
  };

  const runReminders = async () => {
    setBusyKey('reminders'); setError(null); setPrepared([]);
    try {
      const res = await apiFetch<{ due: number; sent: number; emailed: number; prepared: Array<{ to: string; subject: string; text: string }>; skippedAlreadySent: number }>(
        '/api/admin/reminders/run', { method: 'POST', body: JSON.stringify({}) }
      );
      setPrepared(res.prepared || []);
      await loadReminderStatus();
      setSuccess(
        res.sent === 0
          ? `No new reminders to send (${res.due} due item(s), ${res.skippedAlreadySent} already reminded for this window).`
          : `Sent ${res.sent} reminder(s): ${res.emailed} emailed${res.prepared.length ? `, ${res.prepared.length} prepared below to copy and send (SMTP not configured)` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reminder run failed');
    } finally { setBusyKey(null); }
  };

  const loadReminderStatus = async () => {
    if (!isAdmin) return;
    try {
      const res = await apiFetch<{ pending: number; status: ReminderStatus }>('/api/admin/reminders');
      setReminderStatus(res.status);
      setReminderPending(res.pending);
    } catch { /* status card is best-effort; approvals still load */ }
  };

  const load = async () => {
    setLoading(true);
    try {
      setData(await apiFetch<ApprovalsPayload>('/api/admin/approvals'));
      await loadReminderStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading && !data) return <LoadingSpinner label="Loading approvals..." />;

  return (
    <div>
      <PageHeader
        title="Approvals"
        subtitle="Everything waiting on you, in one place — leave, documents, rota, support and compliance expiries"
        actions={
          <div className="flex flex-wrap gap-2">
            {isAdmin && (
              <button type="button" onClick={runReminders} disabled={busyKey === 'reminders'}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg btn-brand text-xs font-semibold disabled:opacity-60">
                <Mail className="w-3.5 h-3.5" /> {busyKey === 'reminders' ? 'Sending…' : 'Run reminders now'}
              </button>
            )}
            <button type="button" onClick={load} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium hover:bg-slate-50">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      {prepared.length > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm space-y-3">
          <div className="font-semibold text-amber-900">Prepared reminder emails (copy and send — SMTP is not configured yet)</div>
          {prepared.map((m, i) => (
            <div key={i}>
              <div className="text-xs text-amber-800 mb-1">To: {m.to} • Subject: {m.subject}</div>
              <textarea readOnly rows={6} value={m.text} aria-label={`Prepared reminder email to ${m.to}`}
                className="w-full px-3 py-2 border border-amber-200 rounded-lg text-xs bg-white" onFocus={(e) => e.target.select()} />
            </div>
          ))}
        </div>
      )}


      {isAdmin && reminderStatus && (
        <section className="card shadow-xs p-4 mb-5" aria-label="Automatic daily reminders">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-brand" /> Automatic daily reminders
                <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${reminderStatus.schedulerEnabled && reminderStatus.companyEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                  {reminderStatus.schedulerEnabled && reminderStatus.companyEnabled ? 'On' : 'Off'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Visa, passport, document and probation expiries (up to {reminderStatus.leadDays} days ahead)
                and interviews in the next 48 hours — emailed and notified automatically, once per window.
              </p>
              <dl className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-slate-400">Schedule</dt>
                  <dd className="font-medium text-slate-800">Daily at {reminderStatus.schedule}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Last run</dt>
                  <dd className="font-medium text-slate-800">
                    {reminderStatus.lastRun
                      ? `${formatDateTime(reminderStatus.lastRun.finishedAt || reminderStatus.lastRun.startedAt)} (${reminderStatus.lastRun.triggerSource}, ${reminderStatus.lastRun.sent} sent)`
                      : 'Not run yet'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Next run</dt>
                  <dd className="font-medium text-slate-800">
                    {reminderStatus.nextRunAt ? formatDateTime(reminderStatus.nextRunAt) : '—'}
                    {reminderPending != null ? ` • ${reminderPending} pending now` : ''}
                  </dd>
                </div>
              </dl>
              {!reminderStatus.companyEnabled && (
                <p className="text-xs text-amber-700 mt-2">Turned off for your company in Settings. Manual runs still work.</p>
              )}
              {!reminderStatus.schedulerEnabled && (
                <p className="text-xs text-amber-700 mt-2">The automatic scheduler is disabled on the server. Manual runs still work.</p>
              )}
            </div>
            <button type="button" onClick={runReminders} disabled={busyKey === 'reminders'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg btn-brand text-xs font-semibold disabled:opacity-60 shrink-0">
              <Mail className="w-3.5 h-3.5" /> {busyKey === 'reminders' ? 'Sending…' : 'Run now'}
            </button>
          </div>
        </section>
      )}

      {data && data.total === 0 ? (
        <EmptyState title="All caught up 🎉" description="Nothing is waiting for approval right now." />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span><strong className="text-slate-900">{data?.total ?? 0}</strong> item(s) need attention</span>
          </div>
          {SECTIONS.map((section) => {
            const rows = data?.items[section.key] || [];
            if (rows.length === 0) return null;
            const Icon = section.icon;
            return (
              <section key={section.key} className="card shadow-xs overflow-hidden" aria-label={section.title}>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-blue-50 text-brand flex items-center justify-center"><Icon className="w-4 h-4" /></span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">{section.title} <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">{rows.length}</span></h2>
                      <p className="text-xs text-slate-500">{section.hint}</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => navigate(section.link)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
                    {section.linkLabel} <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <ul className="divide-y divide-slate-100">
                  {rows.slice(0, 8).map((r) => (
                    <li key={String(r.id ?? r.employee_id)} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => (section.key === 'interviews' ? navigate('/hiring') : r.employee_id && navigate(`/people/${r.employee_id}`))}
                          className="text-sm font-medium text-slate-900 hover:text-brand hover:underline text-left"
                        >
                          {String(r.employee_name || 'Company')}
                          {r.employee_code ? <span className="text-slate-400 font-normal"> ({String(r.employee_code)})</span> : null}
                        </button>
                        <div className="text-xs text-slate-500 truncate">{section.describe(r)}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {section.key === 'documents' && <StatusBadge status={String(r.verification_status)} />}
                        {['leave', 'corrections', 'swaps'].includes(section.key) || (section.key === 'documents' && isAdmin) ? (
                          <>
                            <button type="button" disabled={busyKey !== null}
                              onClick={() => act(section.key, r, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50">
                              <Check className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button type="button" disabled={busyKey !== null}
                              onClick={() => act(section.key, r, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold disabled:opacity-50">
                              <X className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
                {rows.length > 8 && (
                  <div className="px-4 py-2 text-xs text-slate-500 bg-slate-50">…and {rows.length - 8} more — open {section.linkLabel.toLowerCase()} to see all.</div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
