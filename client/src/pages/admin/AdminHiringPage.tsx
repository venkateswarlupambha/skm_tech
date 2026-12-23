import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Briefcase, CalendarClock, ClipboardList, Columns3, LayoutDashboard, List, MapPin, Pencil, Plus, Search, Trash2, Users,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, LoadingSpinner, PageHeader, StatCard, StatusBadge } from '../../components/UI';
import { CandidateDrawer } from './hiring/CandidateDrawer';
import { CandidateFormModal, JobFormModal } from './hiring/HiringForms';
import {
  Avatar, btnPrimary, btnSecondary, Candidate, daysSince, EMPLOYMENT_TYPES, formatWhen, inputCls, Interview,
  JobOpening, money, Option, SOURCE_LABEL, SOURCES, Stage, STAGE_LABEL, STAGES, Stars,
} from './hiring/hiringShared';

type Tab = 'overview' | 'candidates' | 'jobs' | 'interviews' | 'onboarding';

interface Summary {
  openJobs: number;
  totalCandidates: number;
  activeCandidates: number;
  stageCounts: Record<Stage, number>;
  hiredLast30Days: number;
  avgTimeToHireDays: number | null;
  hireRate: number | null;
  offerAcceptance: number | null;
  sources: { source: string; total: number; hired: number }[];
  monthly: { month: string; applied: number; hired: number }[];
  upcomingInterviews: { id: number; scheduled_at: string; mode: string; candidate_id: number; candidate_name: string; job_title: string | null; interviewer_name: string | null }[];
  jobFill: { id: number; title: string; openings_count: number; candidates: number; hired: number; status: string }[];
}

// Chart colours: validated categorical slots 1 & 2 (blue / orange) from the reference palette.
const SERIES_1 = '#257de0';
const SERIES_2 = '#f47230';

const TABS: { key: Tab; label: string; icon: React.ElementType }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'candidates', label: 'Candidates', icon: Users },
  { key: 'jobs', label: 'Job Openings', icon: Briefcase },
  { key: 'interviews', label: 'Interviews', icon: CalendarClock },
  { key: 'onboarding', label: 'Onboarding Checklist', icon: ClipboardList },
];

export function AdminHiringPage() {
  const { user } = useAuth();
  const canAdmin = user?.roleName === 'admin';
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); return p; }, { replace: true });

  const [summary, setSummary] = useState<Summary | null>(null);
  const [jobs, setJobs] = useState<JobOpening[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [employees, setEmployees] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [openCandidate, setOpenCandidate] = useState<number | null>(null);
  const [candidateModal, setCandidateModal] = useState<{ stage?: Stage; jobId?: number | null } | null>(null);
  const [jobModal, setJobModal] = useState<{ job: JobOpening | null } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, j, c, i] = await Promise.all([
        apiFetch<Summary>('/api/hiring/summary'),
        apiFetch<{ jobs: JobOpening[] }>('/api/hiring/jobs'),
        apiFetch<{ candidates: Candidate[] }>('/api/hiring/candidates'),
        apiFetch<{ interviews: Interview[] }>('/api/hiring/interviews'),
      ]);
      setSummary(s);
      setJobs(j.jobs);
      setCandidates(c.candidates);
      setInterviews(i.interviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load hiring data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    Promise.all([
      apiFetch<{ departments: { id: number; name: string }[] }>('/api/admin/departments'),
      apiFetch<{ employees: { id: number; full_name: string; employment_status: string }[] }>('/api/employees'),
    ])
      .then(([d, e]) => {
        setDepartments(d.departments.map((x) => ({ id: x.id, name: x.name })));
        setEmployees(e.employees.filter((x) => x.employment_status === 'active').map((x) => ({ id: x.id, name: x.full_name })));
      })
      .catch(() => { /* dropdowns just stay empty */ });
  }, [loadAll]);

  const moveStage = async (id: number, stage: Stage) => {
    const prev = candidates;
    setCandidates((cs) => cs.map((c) => (c.id === id ? { ...c, stage, stage_changed_at: new Date().toISOString() } : c)));
    try {
      await apiFetch(`/api/hiring/candidates/${id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage }) });
      loadAll();
    } catch (err) {
      setCandidates(prev);
      setError(err instanceof Error ? err.message : 'Could not move candidate');
    }
  };

  if (loading) return <LoadingSpinner label="Loading hiring…" />;

  return (
    <div>
      <PageHeader
        title="Hiring"
        subtitle="Post jobs, track candidates through each stage, schedule interviews, and turn hires into employees."
        actions={
          <>
            <button type="button" className={btnSecondary} onClick={() => setJobModal({ job: null })}>
              <Briefcase className="w-4 h-4" /> New job
            </button>
            <button type="button" className={btnPrimary} onClick={() => setCandidateModal({})}>
              <Plus className="w-4 h-4" /> Add candidate
            </button>
          </>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      <nav className="flex gap-1 border-b border-slate-200 mb-5 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 -mb-px border-b-2 text-sm font-medium whitespace-nowrap ${
              tab === t.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
            {t.key === 'interviews' && interviews.length > 0 && (
              <span className="ml-0.5 px-1.5 rounded-full bg-blue-100 text-blue-700 text-[11px]">{interviews.length}</span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'overview' && summary && (
        <Overview
          summary={summary}
          hasJobs={jobs.length > 0}
          hasCandidates={candidates.length > 0}
          onNewJob={() => setJobModal({ job: null })}
          onNewCandidate={() => setCandidateModal({})}
          onOpenCandidate={setOpenCandidate}
          onGoto={setTab}
        />
      )}

      {tab === 'candidates' && (
        <CandidatesView
          candidates={candidates}
          jobs={jobs}
          onOpen={setOpenCandidate}
          onMove={moveStage}
          onAdd={(stage, jobId) => setCandidateModal({ stage, jobId })}
        />
      )}

      {tab === 'jobs' && (
        <JobsView
          jobs={jobs}
          canAdmin={canAdmin}
          onNew={() => setJobModal({ job: null })}
          onEdit={(job) => setJobModal({ job })}
          onViewCandidates={(jobId) => setParams({ tab: 'candidates', job: String(jobId) })}
          onAddCandidate={(jobId) => setCandidateModal({ jobId })}
          onDelete={async (job) => {
            if (!window.confirm(`Delete "${job.title}"? Its candidates are kept as general applications.`)) return;
            try {
              await apiFetch(`/api/hiring/jobs/${job.id}`, { method: 'DELETE' });
              loadAll();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not delete');
            }
          }}
        />
      )}

      {tab === 'interviews' && <InterviewsView interviews={interviews} onOpen={setOpenCandidate} onGoto={setTab} />}

      {tab === 'onboarding' && <OnboardingChecklist canAdmin={canAdmin} />}

      {openCandidate != null && (
        <CandidateDrawer
          candidateId={openCandidate}
          onClose={() => setOpenCandidate(null)}
          onChanged={loadAll}
          jobs={jobs}
          departments={departments}
          employees={employees}
          canAdmin={canAdmin}
        />
      )}
      {candidateModal && (
        <CandidateFormModal
          open
          onClose={() => setCandidateModal(null)}
          onSaved={(id) => { loadAll(); if (id) setOpenCandidate(id); }}
          jobs={jobs}
          defaultStage={candidateModal.stage}
          defaultJobId={candidateModal.jobId ?? (params.get('job') ? Number(params.get('job')) : null)}
        />
      )}
      {jobModal && (
        <JobFormModal
          open
          onClose={() => setJobModal(null)}
          onSaved={loadAll}
          job={jobModal.job}
          departments={departments}
          employees={employees}
        />
      )}
    </div>
  );
}

// ======================= Overview =======================
function Overview({
  summary, hasJobs, hasCandidates, onNewJob, onNewCandidate, onOpenCandidate, onGoto,
}: {
  summary: Summary;
  hasJobs: boolean;
  hasCandidates: boolean;
  onNewJob: () => void;
  onNewCandidate: () => void;
  onOpenCandidate: (id: number) => void;
  onGoto: (t: Tab) => void;
}) {
  if (!hasJobs && !hasCandidates) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-2xl mx-auto">
        <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
          <Briefcase className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Start hiring in 3 steps</h2>
        <ol className="text-sm text-slate-600 mt-4 space-y-2 text-left max-w-sm mx-auto list-decimal list-inside">
          <li><b>Create a job opening</b> — the role you're hiring for.</li>
          <li><b>Add candidates</b> — people who applied or were referred.</li>
          <li><b>Move them through stages</b> — drag cards on the board, schedule interviews, then convert the hire into an employee in one click.</li>
        </ol>
        <div className="flex justify-center gap-2 mt-6">
          <button type="button" className={btnPrimary} onClick={onNewJob}><Briefcase className="w-4 h-4" /> Create first job</button>
          <button type="button" className={btnSecondary} onClick={onNewCandidate}><Plus className="w-4 h-4" /> Add a candidate</button>
        </div>
      </div>
    );
  }

  const funnel = STAGES.filter((s) => s.key !== 'rejected').map((s) => ({ stage: s.label, candidates: summary.stageCounts[s.key] ?? 0 }));
  const monthly = summary.monthly.map((m) => ({
    ...m,
    label: new Date(`${m.month}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }),
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Open jobs" value={summary.openJobs} sub="Accepting candidates" tone="blue" onClick={() => onGoto('jobs')} />
        <StatCard label="Active candidates" value={summary.activeCandidates} sub={`${summary.totalCandidates} total in pipeline`} tone="indigo" onClick={() => onGoto('candidates')} />
        <StatCard label="Hired (30 days)" value={summary.hiredLast30Days} sub={summary.avgTimeToHireDays != null ? `Avg ${summary.avgTimeToHireDays} days to hire` : 'No hires yet'} tone="emerald" />
        <StatCard
          label="Hire rate"
          value={summary.hireRate != null ? `${summary.hireRate}%` : '—'}
          sub={summary.offerAcceptance != null ? `Offer → hire ${summary.offerAcceptance}%` : 'Of decided candidates'}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Pipeline by stage" subtitle="How many candidates are at each step right now">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={funnel} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="stage" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: '#f1f5f9' }} />
              <Bar dataKey="candidates" name="Candidates" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Applications vs hires" subtitle="Last 6 months">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthly} margin={{ top: 8, right: 8, left: -20, bottom: 0 }} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: '#f1f5f9' }} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#334155' }} />
              <Bar dataKey="applied" name="Applied" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="hired" name="Hired" fill={SERIES_2} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel title="Best candidate sources" subtitle="Where candidates and hires come from">
          {summary.sources.length === 0 ? (
            <Empty text="No candidates yet." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 text-left">
                  <th className="font-medium pb-2">Source</th>
                  <th className="font-medium pb-2 text-right">Candidates</th>
                  <th className="font-medium pb-2 text-right">Hired</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.sources.map((s) => {
                  const max = summary.sources[0]?.total || 1;
                  return (
                    <tr key={s.source}>
                      <td className="py-2">
                        <div className="text-slate-800">{SOURCE_LABEL[s.source] ?? s.source}</div>
                        <div className="h-1.5 mt-1 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${(s.total / max) * 100}%`, background: SERIES_1 }} />
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums text-slate-700">{s.total}</td>
                      <td className="py-2 text-right tabular-nums text-slate-700">{s.hired}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Open positions" subtitle="Hires made against each opening" action={<LinkBtn onClick={() => onGoto('jobs')}>All jobs</LinkBtn>}>
          {summary.jobFill.length === 0 ? (
            <Empty text="No open jobs." />
          ) : (
            <ul className="space-y-3">
              {summary.jobFill.map((j) => {
                const pct = Math.min(100, Math.round((j.hired / Math.max(1, j.openings_count)) * 100));
                return (
                  <li key={j.id}>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-800 truncate">{j.title}</span>
                      <span className="text-slate-500 tabular-nums shrink-0 ml-2">{j.hired}/{j.openings_count} filled</span>
                    </div>
                    <div className="h-1.5 mt-1 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{j.candidates} candidate{j.candidates === 1 ? '' : 's'}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Upcoming interviews" action={<LinkBtn onClick={() => onGoto('interviews')}>View all</LinkBtn>}>
          {summary.upcomingInterviews.length === 0 ? (
            <Empty text="Nothing scheduled. Open a candidate and click “Schedule interview”." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {summary.upcomingInterviews.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => onOpenCandidate(i.candidate_id)} className="w-full text-left py-2 hover:bg-slate-50 rounded-lg px-1">
                    <div className="text-sm font-medium text-slate-900">{i.candidate_name}</div>
                    <div className="text-xs text-slate-500">
                      {formatWhen(i.scheduled_at)} · {i.mode.replace('_', ' ')}{i.job_title ? ` · ${i.job_title}` : ''}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      <div className="h-64 mt-3">{children}</div>
    </div>
  );
}

function Panel({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
      <div className="flex items-start justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

const LinkBtn = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="text-xs font-medium text-blue-700 hover:underline">{children}</button>
);
const Empty = ({ text }: { text: string }) => <p className="text-sm text-slate-500 py-4 text-center">{text}</p>;

// ======================= Candidates (board + list) =======================
function CandidatesView({
  candidates, jobs, onOpen, onMove, onAdd,
}: {
  candidates: Candidate[];
  jobs: JobOpening[];
  onOpen: (id: number) => void;
  onMove: (id: number, stage: Stage) => void;
  onAdd: (stage?: Stage, jobId?: number | null) => void;
}) {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'list' ? 'list' : 'board';
  const jobFilter = params.get('job') || '';
  const [q, setQ] = useState('');
  const [source, setSource] = useState('');
  const [showRejected, setShowRejected] = useState(false);
  const [dragOver, setDragOver] = useState<Stage | null>(null);

  const setParam = (k: string, v: string) =>
    setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return candidates.filter(
      (c) =>
        (!jobFilter || String(c.job_opening_id) === jobFilter) &&
        (!source || c.source === source) &&
        (!term || c.full_name.toLowerCase().includes(term) || c.email.toLowerCase().includes(term) || c.current_title.toLowerCase().includes(term))
    );
  }, [candidates, jobFilter, source, q]);

  const columns = STAGES.filter((s) => showRejected || s.key !== 'rejected');

  return (
    <div>
      {/* Filter row */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className={`${inputCls} pl-9`} placeholder="Search name, email, title…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={`${inputCls} w-auto`} value={jobFilter} onChange={(e) => setParam('job', e.target.value)}>
          <option value="">All jobs</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <select className={`${inputCls} w-auto`} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          {SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        {view === 'board' && (
          <label className="flex items-center gap-1.5 text-sm text-slate-600 px-1">
            <input type="checkbox" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> Show rejected
          </label>
        )}
        <div className="ml-auto inline-flex rounded-lg border border-slate-300 overflow-hidden">
          <button type="button" onClick={() => setParam('view', '')} className={`px-3 py-2 text-sm inline-flex items-center gap-1.5 ${view === 'board' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>
            <Columns3 className="w-4 h-4" /> Board
          </button>
          <button type="button" onClick={() => setParam('view', 'list')} className={`px-3 py-2 text-sm inline-flex items-center gap-1.5 ${view === 'list' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>
            <List className="w-4 h-4" /> List
          </button>
        </div>
      </div>

      {candidates.length === 0 ? (
        <div className="text-center py-14 border border-dashed border-slate-300 rounded-2xl bg-white">
          <Users className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="mt-2 font-semibold text-slate-800">No candidates yet</div>
          <p className="text-sm text-slate-500 mt-1">Add people who applied or were referred, then drag them across the stages.</p>
          <button type="button" className={`${btnPrimary} mt-4`} onClick={() => onAdd()}><Plus className="w-4 h-4" /> Add your first candidate</button>
        </div>
      ) : view === 'board' ? (
        <>
          <p className="text-xs text-slate-500 mb-2">Tip: drag a card to another column to change its stage, or click it to open the full profile.</p>
          <div className="flex gap-3 overflow-x-auto pb-4">
            {columns.map((col) => {
              const items = filtered.filter((c) => c.stage === col.key);
              return (
                <section
                  key={col.key}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(col.key); }}
                  onDragLeave={() => setDragOver((d) => (d === col.key ? null : d))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const id = Number(e.dataTransfer.getData('text/candidate'));
                    const c = candidates.find((x) => x.id === id);
                    if (c && c.stage !== col.key) onMove(id, col.key);
                  }}
                  className={`w-64 shrink-0 rounded-xl border-t-4 ${col.ring} bg-slate-100/70 flex flex-col max-h-[70vh] ${dragOver === col.key ? 'ring-2 ring-blue-400 bg-blue-50' : ''}`}
                >
                  <header className="px-3 pt-2.5 pb-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-800">{col.label}</h3>
                      <span className="text-xs font-semibold text-slate-500 bg-white rounded-full px-2 py-0.5">{items.length}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">{col.hint}</p>
                  </header>
                  <div className="px-2 pb-2 space-y-2 overflow-y-auto flex-1">
                    {items.map((c) => (
                      <article
                        key={c.id}
                        draggable={!c.employee_id}
                        onDragStart={(e) => e.dataTransfer.setData('text/candidate', String(c.id))}
                        onClick={() => onOpen(c.id)}
                        className="bg-white rounded-lg border border-slate-200 p-2.5 shadow-xs hover:shadow-md hover:border-blue-300 cursor-pointer"
                      >
                        <div className="flex items-start gap-2">
                          <Avatar name={c.full_name} />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-slate-900 truncate">{c.full_name}</div>
                            <div className="text-[11px] text-slate-500 truncate">{c.job_title || c.current_title || 'General application'}</div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          <Stars value={c.rating} size="w-3 h-3" />
                          <span className="text-[11px] text-slate-400" title="Days in this stage">{daysSince(c.stage_changed_at)}d</span>
                        </div>
                        {c.next_interview_at && (
                          <div className="mt-1.5 text-[11px] text-indigo-700 bg-indigo-50 rounded px-1.5 py-0.5 truncate">
                            Interview {formatWhen(c.next_interview_at)}
                          </div>
                        )}
                        {c.employee_id && <div className="mt-1.5 text-[11px] text-emerald-700 bg-emerald-50 rounded px-1.5 py-0.5">Employee created</div>}
                      </article>
                    ))}
                    {col.key !== 'hired' && col.key !== 'rejected' && (
                      <button type="button" onClick={() => onAdd(col.key, jobFilter ? Number(jobFilter) : null)} className="w-full text-xs text-slate-500 hover:text-blue-700 hover:bg-white rounded-lg py-1.5 inline-flex items-center justify-center gap-1">
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 text-left">
              <tr>
                <th className="px-4 py-2.5 font-medium">Candidate</th>
                <th className="px-4 py-2.5 font-medium">Job</th>
                <th className="px-4 py-2.5 font-medium">Stage</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium">Rating</th>
                <th className="px-4 py-2.5 font-medium">In stage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} onClick={() => onOpen(c.id)} className="hover:bg-blue-50/40 cursor-pointer">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Avatar name={c.full_name} />
                      <div>
                        <div className="font-medium text-slate-900">{c.full_name}</div>
                        <div className="text-xs text-slate-500">{c.email || c.phone || '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{c.job_title || '—'}</td>
                  <td className="px-4 py-2.5">
                    <select
                      value={c.stage}
                      disabled={!!c.employee_id}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onMove(c.id, e.target.value as Stage)}
                      className="text-xs border border-slate-300 rounded-md px-2 py-1 bg-white"
                    >
                      {STAGES.map((s) => <option key={s.key} value={s.key}>{STAGE_LABEL[s.key]}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{SOURCE_LABEL[c.source] ?? c.source}</td>
                  <td className="px-4 py-2.5"><Stars value={c.rating} size="w-3.5 h-3.5" /></td>
                  <td className="px-4 py-2.5 text-slate-500 tabular-nums">{daysSince(c.stage_changed_at)} days</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No candidates match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ======================= Jobs =======================
function JobsView({
  jobs, canAdmin, onNew, onEdit, onDelete, onViewCandidates, onAddCandidate,
}: {
  jobs: JobOpening[];
  canAdmin: boolean;
  onNew: () => void;
  onEdit: (j: JobOpening) => void;
  onDelete: (j: JobOpening) => void;
  onViewCandidates: (id: number) => void;
  onAddCandidate: (id: number) => void;
}) {
  if (jobs.length === 0) {
    return (
      <div className="text-center py-14 border border-dashed border-slate-300 rounded-2xl bg-white">
        <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
        <div className="mt-2 font-semibold text-slate-800">No job openings yet</div>
        <p className="text-sm text-slate-500 mt-1">Create a job for each role you're hiring for. Candidates are tracked against it.</p>
        <button type="button" className={`${btnPrimary} mt-4`} onClick={onNew}><Plus className="w-4 h-4" /> Create a job opening</button>
      </div>
    );
  }
  const typeLabel = Object.fromEntries(EMPLOYMENT_TYPES.map((t) => [t.key, t.label]));
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {jobs.map((j) => (
        <div key={j.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-semibold text-slate-900 truncate">{j.title}</h3>
              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                {j.department_name && <span>{j.department_name}</span>}
                {j.location && <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" />{j.location}</span>}
                <span>{typeLabel[j.employment_type] ?? j.employment_type}</span>
              </div>
            </div>
            <StatusBadge status={j.status} />
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4 text-center">
            <Mini label="Candidates" value={j.candidate_count} />
            <Mini label="Active" value={j.active_count} />
            <Mini label="Hired" value={`${j.hired_count}/${j.openings_count}`} />
          </div>
          <div className="text-xs text-slate-500 mt-3 space-y-0.5">
            {(j.salary_min != null || j.salary_max != null) && <div>Salary: {money(j.salary_min) || '?'} – {money(j.salary_max) || '?'}</div>}
            {j.hiring_manager_name && <div>Hiring manager: {j.hiring_manager_name}</div>}
            {j.target_date && <div>Target date: {j.target_date}</div>}
          </div>
          <div className="mt-auto pt-4 flex items-center gap-2">
            <button type="button" className={`${btnPrimary} flex-1 py-1.5`} onClick={() => onViewCandidates(j.id)}>View pipeline</button>
            <button type="button" className={`${btnSecondary} py-1.5`} onClick={() => onAddCandidate(j.id)} title="Add candidate"><Plus className="w-4 h-4" /></button>
            <button type="button" className={`${btnSecondary} py-1.5`} onClick={() => onEdit(j)} title="Edit"><Pencil className="w-4 h-4" /></button>
            {canAdmin && (
              <button type="button" className={`${btnSecondary} py-1.5 text-rose-600`} onClick={() => onDelete(j)} title="Delete"><Trash2 className="w-4 h-4" /></button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

const Mini = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="bg-slate-50 rounded-lg py-2">
    <div className="text-lg font-bold text-slate-900 tabular-nums">{value}</div>
    <div className="text-[11px] text-slate-500">{label}</div>
  </div>
);

// ======================= Interviews =======================
function InterviewsView({ interviews, onOpen, onGoto }: { interviews: Interview[]; onOpen: (id: number) => void; onGoto: (t: Tab) => void }) {
  if (interviews.length === 0) {
    return (
      <div className="text-center py-14 border border-dashed border-slate-300 rounded-2xl bg-white">
        <CalendarClock className="w-8 h-8 text-slate-300 mx-auto" />
        <div className="mt-2 font-semibold text-slate-800">No upcoming interviews</div>
        <p className="text-sm text-slate-500 mt-1">Open a candidate and click <b>Schedule interview</b>.</p>
        <button type="button" className={`${btnSecondary} mt-4`} onClick={() => onGoto('candidates')}>Go to candidates</button>
      </div>
    );
  }
  const groups = new Map<string, Interview[]>();
  for (const iv of interviews) {
    const key = new Date(iv.scheduled_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    groups.set(key, [...(groups.get(key) ?? []), iv]);
  }
  return (
    <div className="space-y-5 max-w-3xl">
      {[...groups.entries()].map(([day, items]) => (
        <section key={day}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">{day}</h3>
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            {items.map((iv) => (
              <button key={iv.id} type="button" onClick={() => onOpen(iv.candidate_id)} className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center gap-4">
                <div className="w-14 text-sm font-semibold text-blue-700 tabular-nums">
                  {new Date(iv.scheduled_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-slate-900">{iv.candidate_name}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {iv.job_title || 'General'} · {iv.mode.replace('_', ' ')} · {iv.duration_minutes} min
                    {iv.interviewer_name ? ` · with ${iv.interviewer_name}` : ''}
                  </div>
                </div>
                {iv.location && <div className="text-xs text-slate-500 truncate max-w-[180px]">{iv.location}</div>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ======================= Onboarding checklist (unchanged behaviour) =======================
interface TemplateItem { id: number; title: string; sort_order: number }

function OnboardingChecklist({ canAdmin }: { canAdmin: boolean }) {
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [onboarding, setOnboarding] = useState<{ id: number; full_name: string; employee_code: string; onboarding_status: string; onboarding_done?: number; onboarding_total?: number; start_date: string }[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const [t, e] = await Promise.all([
        apiFetch<{ templates: TemplateItem[] }>('/api/employees/onboarding/templates'),
        apiFetch<{ employees: typeof onboarding }>('/api/employees'),
      ]);
      setTemplates(t.templates);
      setOnboarding(e.employees.filter((x) => x.onboarding_status !== 'completed'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900">New starters still onboarding</h2>
        <p className="text-xs text-slate-500 mb-3">Each new employee gets the checklist on the right. Open them to tick items off.</p>
        {onboarding.length === 0 ? (
          <Empty text="Everyone has finished onboarding." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {onboarding.map((e) => {
              const total = e.onboarding_total || 0;
              const done = e.onboarding_done || 0;
              return (
                <li key={e.id} className="py-2.5 flex items-center gap-3">
                  <Avatar name={e.full_name} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900">{e.full_name} <span className="text-slate-400 font-normal">{e.employee_code}</span></div>
                    <div className="h-1.5 mt-1 rounded-full bg-slate-100 overflow-hidden max-w-xs">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{done}/{total} done · starts {e.start_date}</div>
                  </div>
                  <StatusBadge status={e.onboarding_status} />
                  <button type="button" className={`${btnSecondary} py-1 text-xs`} onClick={() => navigate(`/admin/employees/${e.id}`)}>Open</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900">Standard checklist</h2>
        <p className="text-xs text-slate-500 mb-3">Applied automatically to every new employee.</p>
        {canAdmin && (
          <form
            className="flex gap-2 mb-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!title.trim()) return;
              await apiFetch('/api/employees/onboarding/templates', {
                method: 'POST',
                body: JSON.stringify({ title: title.trim(), sortOrder: templates.length + 1, isRequired: true }),
              });
              setTitle('');
              load();
            }}
          >
            <input className={inputCls} placeholder="e.g. Sign contract" value={title} onChange={(e) => setTitle(e.target.value)} />
            <button type="submit" className={btnPrimary}>Add</button>
          </form>
        )}
        <ol className="space-y-1.5">
          {templates.map((t, i) => (
            <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 text-sm">
              <span className="text-slate-800">{i + 1}. {t.title}</span>
              {canAdmin && (
                <button type="button" className="text-slate-400 hover:text-rose-600" onClick={async () => {
                  await apiFetch(`/api/employees/onboarding/templates/${t.id}`, { method: 'DELETE' });
                  load();
                }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
