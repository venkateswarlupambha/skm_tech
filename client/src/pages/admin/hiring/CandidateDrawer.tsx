import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, CalendarPlus, CheckCircle2, Clock, Mail, MessageSquare, Pencil, Phone, Trash2, UserCheck, X, XCircle,
} from 'lucide-react';
import { apiFetch } from '../../../api/client';
import { AlertBanner, LoadingSpinner, StatusBadge } from '../../../components/UI';
import { CandidateFormModal, ConvertModal, InterviewFormModal } from './HiringForms';
import {
  Activity, Avatar, btnPrimary, btnSecondary, Candidate, formatWhen, inputCls, Interview, JobOpening, money, Option,
  SOURCE_LABEL, Stage, STAGES, Stars,
} from './hiringShared';

export function CandidateDrawer({
  candidateId, onClose, onChanged, jobs, departments, employees, canAdmin,
}: {
  candidateId: number;
  onClose: () => void;
  onChanged: () => void;
  jobs: JobOpening[];
  departments: Option[];
  employees: Option[];
  canAdmin: boolean;
}) {
  const [data, setData] = useState<{ candidate: Candidate; activities: Activity[]; interviews: Interview[] } | null>(null);
  const [tab, setTab] = useState<'overview' | 'timeline' | 'interviews'>('overview');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<'edit' | 'interview' | 'convert' | 'reject' | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setData(await apiFetch(`/api/hiring/candidates/${candidateId}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load candidate');
    }
  }, [candidateId]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !modal && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose]);

  const refresh = async () => {
    await load();
    onChanged();
  };

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const moveTo = (stage: Stage, reason = '') =>
    act(() => apiFetch(`/api/hiring/candidates/${candidateId}/stage`, { method: 'PATCH', body: JSON.stringify({ stage, reason }) }));

  const c = data?.candidate;
  const idx = c ? STAGES.findIndex((s) => s.key === c.stage) : -1;
  const nextStage = c && idx >= 0 && idx < 4 ? STAGES[idx + 1] : null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full bg-white shadow-2xl flex flex-col">
        {!c ? (
          <div className="p-6">{error ? <AlertBanner type="error" message={error} /> : <LoadingSpinner />}</div>
        ) : (
          <>
            {/* Header */}
            <div className="px-5 pt-5 pb-4 border-b border-slate-200">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={c.full_name} />
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-slate-900 truncate">{c.full_name}</h2>
                    <div className="text-xs text-slate-500 truncate">
                      {c.job_title ? `Applying for ${c.job_title}` : 'General application'} · {SOURCE_LABEL[c.source] ?? c.source}
                    </div>
                  </div>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Stage stepper */}
              <div className="mt-4 flex items-center gap-1" role="list" aria-label="Hiring stage">
                {STAGES.slice(0, 5).map((s, i) => {
                  const done = c.stage !== 'rejected' && i <= idx;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      role="listitem"
                      title={`Move to ${s.label}`}
                      disabled={!!c.employee_id}
                      onClick={() => c.stage !== s.key && moveTo(s.key)}
                      className={`flex-1 text-[11px] font-semibold py-1.5 rounded-md transition ${
                        done ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      } ${c.stage === s.key ? 'ring-2 ring-blue-300' : ''}`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
              {c.stage === 'rejected' && (
                <div className="mt-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-1">
                  Rejected{c.rejection_reason ? `: ${c.rejection_reason}` : ''}
                </div>
              )}

              {/* Primary actions */}
              <div className="mt-4 flex flex-wrap gap-2">
                {c.employee_id ? (
                  <button type="button" className={btnPrimary} onClick={() => navigate(`/admin/employees/${c.employee_id}`)}>
                    <UserCheck className="w-4 h-4" /> Open employee record
                  </button>
                ) : c.stage === 'hired' || c.stage === 'offer' ? (
                  canAdmin && (
                    <button type="button" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700" onClick={() => setModal('convert')}>
                      <UserCheck className="w-4 h-4" /> Convert to employee
                    </button>
                  )
                ) : nextStage && c.stage !== 'rejected' ? (
                  <button type="button" className={btnPrimary} onClick={() => moveTo(nextStage.key)}>
                    Move to {nextStage.label} <ArrowRight className="w-4 h-4" />
                  </button>
                ) : null}
                {!c.employee_id && (
                  <button type="button" className={btnSecondary} onClick={() => setModal('interview')}>
                    <CalendarPlus className="w-4 h-4" /> Schedule interview
                  </button>
                )}
                <button type="button" className={btnSecondary} onClick={() => setModal('edit')}>
                  <Pencil className="w-4 h-4" /> Edit
                </button>
                {!c.employee_id && c.stage !== 'rejected' && (
                  <button type="button" className={`${btnSecondary} text-rose-700`} onClick={() => setModal('reject')}>
                    <XCircle className="w-4 h-4" /> Reject
                  </button>
                )}
                {c.stage === 'rejected' && (
                  <button type="button" className={btnSecondary} onClick={() => moveTo('screening')}>Reopen</button>
                )}
              </div>
            </div>

            <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

            {/* Tabs */}
            <div className="px-5 border-b border-slate-200 flex gap-4 text-sm">
              {(['overview', 'timeline', 'interviews'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`py-2.5 -mb-px border-b-2 capitalize font-medium ${tab === t ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                >
                  {t}
                  {t === 'interviews' && data.interviews.length > 0 && <span className="ml-1 text-xs text-slate-400">({data.interviews.length})</span>}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {tab === 'overview' && (
                <div className="space-y-4">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <Info label="Email" icon={<Mail className="w-3.5 h-3.5" />}>
                      {c.email ? <a className="text-blue-700 hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : '—'}
                    </Info>
                    <Info label="Phone" icon={<Phone className="w-3.5 h-3.5" />}>
                      {c.phone ? <a className="text-blue-700 hover:underline" href={`tel:${c.phone}`}>{c.phone}</a> : '—'}
                    </Info>
                    <Info label="Current title">{c.current_title || '—'}</Info>
                    <Info label="Experience">{c.experience_years != null ? `${c.experience_years} yrs` : '—'}</Info>
                    <Info label="Expected salary">{money(c.expected_salary) || '—'}</Info>
                    <Info label="Rating">
                      <Stars value={c.rating} onChange={(v) => act(() => apiFetch(`/api/hiring/candidates/${c.id}`, { method: 'PUT', body: JSON.stringify({ rating: v }) }))} />
                    </Info>
                    <Info label="Next interview" icon={<Clock className="w-3.5 h-3.5" />}>
                      {c.next_interview_at ? formatWhen(c.next_interview_at) : '—'}
                    </Info>
                    <Info label="Added">{formatWhen(c.created_at)}</Info>
                  </dl>
                  {c.notes && (
                    <div>
                      <div className="text-xs font-semibold text-slate-500 mb-1">Notes</div>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 rounded-lg p-3">{c.notes}</p>
                    </div>
                  )}
                  {canAdmin && !c.employee_id && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-rose-600"
                      onClick={() => {
                        if (window.confirm(`Delete ${c.full_name}? This removes their timeline and interviews too.`)) {
                          act(async () => {
                            await apiFetch(`/api/hiring/candidates/${c.id}`, { method: 'DELETE' });
                            onClose();
                          });
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete candidate
                    </button>
                  )}
                </div>
              )}

              {tab === 'timeline' && (
                <div>
                  <form
                    className="flex gap-2 mb-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!note.trim()) return;
                      act(async () => {
                        await apiFetch(`/api/hiring/candidates/${c.id}/notes`, { method: 'POST', body: JSON.stringify({ content: note.trim() }) });
                        setNote('');
                      });
                    }}
                  >
                    <input className={inputCls} placeholder="Add a note (e.g. 'Called — available from March')" value={note} onChange={(e) => setNote(e.target.value)} />
                    <button type="submit" className={btnPrimary}>Add</button>
                  </form>
                  <ol className="relative border-l border-slate-200 ml-2 space-y-4">
                    {data.activities.map((a) => (
                      <li key={a.id} className="ml-4">
                        <span className="absolute -left-[7px] mt-1 w-3.5 h-3.5 rounded-full bg-white border-2 border-blue-500" />
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                          {a.activity_type === 'note' ? <MessageSquare className="w-3 h-3" /> : a.activity_type === 'converted' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : null}
                          {a.actor_name} · {formatWhen(a.created_at)}
                        </div>
                        <div className="text-sm text-slate-800 mt-0.5 whitespace-pre-wrap">{a.content}</div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {tab === 'interviews' && (
                <div className="space-y-3">
                  {data.interviews.length === 0 && (
                    <div className="text-sm text-slate-500 text-center py-8">
                      No interviews yet.{' '}
                      <button type="button" className="text-blue-700 font-medium hover:underline" onClick={() => setModal('interview')}>Schedule one</button>
                    </div>
                  )}
                  {data.interviews.map((iv) => (
                    <InterviewCard key={iv.id} iv={iv} onUpdate={(body) => act(() => apiFetch(`/api/hiring/interviews/${iv.id}`, { method: 'PUT', body: JSON.stringify(body) }))} />
                  ))}
                </div>
              )}
            </div>

            {modal === 'edit' && (
              <CandidateFormModal open onClose={() => setModal(null)} onSaved={refresh} candidate={c} jobs={jobs} />
            )}
            {modal === 'interview' && (
              <InterviewFormModal open onClose={() => setModal(null)} onSaved={() => { setTab('interviews'); refresh(); }} candidateId={c.id} candidateName={c.full_name} employees={employees} />
            )}
            {modal === 'convert' && (
              <ConvertModal
                open
                onClose={() => setModal(null)}
                candidate={c}
                departments={departments}
                employees={employees}
                onDone={(employeeId) => {
                  setModal(null);
                  onChanged();
                  navigate(`/admin/employees/${employeeId}`);
                }}
              />
            )}
            {modal === 'reject' && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
                <form
                  className="bg-white rounded-2xl shadow-xl p-5 w-full max-w-md space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setModal(null);
                    moveTo('rejected', rejectReason.trim());
                    setRejectReason('');
                  }}
                >
                  <h3 className="font-semibold text-slate-900">Reject {c.full_name}?</h3>
                  <input autoFocus className={inputCls} placeholder="Reason (optional) — e.g. salary mismatch" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                  <div className="flex justify-end gap-2">
                    <button type="button" className={btnSecondary} onClick={() => setModal(null)}>Cancel</button>
                    <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700">Reject</button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

function Info({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500 flex items-center gap-1">{icon}{label}</dt>
      <dd className="text-slate-800 mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function InterviewCard({ iv, onUpdate }: { iv: Interview; onUpdate: (body: Record<string, unknown>) => void }) {
  const [feedback, setFeedback] = useState(iv.feedback);
  const [rating, setRating] = useState(iv.rating);
  const isPast = new Date(iv.scheduled_at).getTime() < Date.now();
  return (
    <div className="border border-slate-200 rounded-xl p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-900">{formatWhen(iv.scheduled_at)}</div>
          <div className="text-xs text-slate-500">
            {iv.mode.replace('_', ' ')} · {iv.duration_minutes} min{iv.interviewer_name ? ` · with ${iv.interviewer_name}` : ''}
            {iv.location ? ` · ${iv.location}` : ''}
          </div>
        </div>
        <StatusBadge status={iv.status} />
      </div>
      {iv.status === 'scheduled' ? (
        <div className="mt-3 space-y-2">
          {isPast && <div className="text-xs text-amber-700">This interview time has passed — record the outcome.</div>}
          <textarea rows={2} className={inputCls} placeholder="Feedback (optional)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Stars value={rating} onChange={setRating} />
            <div className="flex gap-2">
              <button type="button" className="text-xs px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-medium" onClick={() => onUpdate({ status: 'completed', feedback, rating })}>Completed</button>
              <button type="button" className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium" onClick={() => onUpdate({ status: 'no_show', feedback })}>No-show</button>
              <button type="button" className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium" onClick={() => onUpdate({ status: 'cancelled' })}>Cancel</button>
            </div>
          </div>
        </div>
      ) : (
        (iv.feedback || iv.rating > 0) && (
          <div className="mt-2 text-sm text-slate-700">
            {iv.rating > 0 && <Stars value={iv.rating} />}
            {iv.feedback && <p className="mt-1 whitespace-pre-wrap">{iv.feedback}</p>}
          </div>
        )
      )}
    </div>
  );
}
