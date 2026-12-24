import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Trash2, ArrowRight, CalendarClock, Star, UserPlus, Briefcase, Mail, CheckCircle2,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatGbp, formatUkDate } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';
import { useAuth } from '../../context/AuthContext';

const STAGES = [
  { key: 'applied', label: 'Applied' },
  { key: 'screening', label: 'Screening' },
  { key: 'interview', label: 'Interview' },
  { key: 'offer', label: 'Offer' },
  { key: 'hired', label: 'Hired' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'withdrawn', label: 'Withdrawn' },
] as const;

interface Opening {
  id: number; title: string; department_id: number | null; department_name?: string | null;
  location: string; employment_type: string; status: string; openings_count: number;
  salary_min_gbp: number | null; salary_max_gbp: number | null; description: string; candidate_count: number;
}
interface Candidate {
  id: number; opening_id: number | null; opening_title?: string | null; department_id: number | null;
  department_name?: string | null; full_name: string; email: string; phone: string; job_title: string;
  source: string; stage: string; rating: number | null; salary_expectation_gbp: number | null;
  notice_period: string; right_to_work_notes: string; summary: string;
  converted_employee_id: number | null; interview_count: number; next_interview_at: string | null;
  created_at: string; updated_at: string;
}
interface Interview {
  id: number; candidate_id: number; candidate_name?: string; candidate_job_title?: string;
  title: string; interview_type: string; scheduled_at: string; duration_minutes: number;
  location_or_link: string; interviewers: string; status: string; feedback: string; rating: number | null;
}
interface TemplateItem { id: number; title: string; description: string; sort_order: number; is_required: number; }

const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';

export function AdminHiringPage() {
  const { user } = useAuth();
  const isAdmin = user?.roleName === 'admin';
  const navigate = useNavigate();
  const [tab, setTab] = useState<'pipeline' | 'openings' | 'interviews' | 'onboarding'>('pipeline');
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [preparedEmail, setPreparedEmail] = useState<{ to: string; subject: string; text: string } | null>(null);

  const [candidateModal, setCandidateModal] = useState(false);
  const [openingModal, setOpeningModal] = useState(false);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [notes, setNotes] = useState<Array<Record<string, string | number>>>([]);
  const [candidateInterviews, setCandidateInterviews] = useState<Interview[]>([]);
  const [newNote, setNewNote] = useState('');
  const [newTemplate, setNewTemplate] = useState('');
  const [busy, setBusy] = useState(false);

  const [candForm, setCandForm] = useState({
    fullName: '', email: '', phone: '', openingId: '', departmentId: '', jobTitle: '',
    source: '', salaryExpectationGbp: '', noticePeriod: '', rightToWorkNotes: '', summary: '',
  });
  const [openingForm, setOpeningForm] = useState({
    title: '', departmentId: '', location: '', employmentType: 'full_time', openingsCount: '1',
    salaryMinGbp: '', salaryMaxGbp: '', description: '',
  });
  const [interviewForm, setInterviewForm] = useState({
    title: 'Interview', interviewType: 'video', scheduledAt: '', durationMinutes: '60',
    locationOrLink: '', interviewers: '', sendInviteEmail: true,
  });
  const [convertForm, setConvertForm] = useState({
    startDate: new Date().toISOString().slice(0, 10), salaryGbp: '', probationMonths: '3',
    sendInvite: true, generateOfferLetter: true, workLocation: '', noticePeriod: '1 month', hoursPerWeek: '37.5',
  });
  const [feedback, setFeedback] = useState<Record<number, { text: string; rating: string; status: string }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, deptRes, empRes, tplRes] = await Promise.all([
        apiFetch<{ openings: Opening[]; candidates: Candidate[]; interviews: Interview[] }>('/api/hiring/overview'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ templates: TemplateItem[] }>('/api/employees/onboarding/templates'),
      ]);
      setOpenings(overview.openings);
      setCandidates(overview.candidates);
      setInterviews(overview.interviews);
      setDepartments(deptRes.departments);
      setEmployees(empRes.employees);
      setTemplates(tplRes.templates);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load hiring data');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCandidate = async (c: Candidate) => {
    setSelected(c);
    setConvertForm((f) => ({ ...f, salaryGbp: c.salary_expectation_gbp ? String(c.salary_expectation_gbp) : '' }));
    try {
      const res = await apiFetch<{ candidate: Candidate; notes: Array<Record<string, string | number>>; interviews: Interview[] }>(
        `/api/hiring/candidates/${c.id}`
      );
      setSelected(res.candidate);
      setNotes(res.notes);
      setCandidateInterviews(res.interviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load candidate');
    }
  };

  const refreshSelected = async (id: number) => {
    const res = await apiFetch<{ candidate: Candidate; notes: Array<Record<string, string | number>>; interviews: Interview[] }>(
      `/api/hiring/candidates/${id}`
    );
    setSelected(res.candidate);
    setNotes(res.notes);
    setCandidateInterviews(res.interviews);
  };

  const addCandidate = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await apiFetch('/api/hiring/candidates', {
        method: 'POST',
        body: JSON.stringify({
          fullName: candForm.fullName, email: candForm.email, phone: candForm.phone,
          openingId: candForm.openingId ? Number(candForm.openingId) : null,
          departmentId: candForm.departmentId ? Number(candForm.departmentId) : null,
          jobTitle: candForm.jobTitle, source: candForm.source,
          salaryExpectationGbp: candForm.salaryExpectationGbp ? Number(candForm.salaryExpectationGbp) : null,
          noticePeriod: candForm.noticePeriod, rightToWorkNotes: candForm.rightToWorkNotes,
          summary: candForm.summary,
        }),
      });
      setCandidateModal(false);
      setCandForm({ fullName: '', email: '', phone: '', openingId: '', departmentId: '', jobTitle: '', source: '', salaryExpectationGbp: '', noticePeriod: '', rightToWorkNotes: '', summary: '' });
      setSuccess('Candidate added to the pipeline.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add candidate'); }
    finally { setBusy(false); }
  };

  const addOpening = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await apiFetch('/api/hiring/openings', {
        method: 'POST',
        body: JSON.stringify({
          title: openingForm.title,
          departmentId: openingForm.departmentId ? Number(openingForm.departmentId) : null,
          location: openingForm.location, employmentType: openingForm.employmentType,
          openingsCount: Number(openingForm.openingsCount) || 1,
          salaryMinGbp: openingForm.salaryMinGbp ? Number(openingForm.salaryMinGbp) : null,
          salaryMaxGbp: openingForm.salaryMaxGbp ? Number(openingForm.salaryMaxGbp) : null,
          description: openingForm.description,
        }),
      });
      setOpeningModal(false);
      setSuccess('Job opening created.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create opening'); }
    finally { setBusy(false); }
  };

  const setStage = async (c: Candidate, stage: string) => {
    try {
      await apiFetch(`/api/hiring/candidates/${c.id}`, { method: 'PUT', body: JSON.stringify({ stage }) });
      setSuccess(`${c.full_name} moved to ${stage.replace(/_/g, ' ')}.`);
      await load();
      if (selected?.id === c.id) await refreshSelected(c.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to move candidate'); }
  };

  const addNote = async () => {
    if (!selected || !newNote.trim()) return;
    try {
      await apiFetch(`/api/hiring/candidates/${selected.id}/notes`, { method: 'POST', body: JSON.stringify({ note: newNote.trim() }) });
      setNewNote('');
      await refreshSelected(selected.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add note'); }
  };

  const scheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusy(true); setError(null); setPreparedEmail(null);
    try {
      const res = await apiFetch<{ email: { sent: boolean; prepared: { to: string; subject: string; text: string } | null } | null }>(
        `/api/hiring/candidates/${selected.id}/interviews`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: interviewForm.title, interviewType: interviewForm.interviewType,
            scheduledAt: new Date(interviewForm.scheduledAt).toISOString(),
            durationMinutes: Number(interviewForm.durationMinutes) || 60,
            locationOrLink: interviewForm.locationOrLink, interviewers: interviewForm.interviewers,
            sendInviteEmail: interviewForm.sendInviteEmail,
          }),
        }
      );
      if (res.email?.prepared) setPreparedEmail(res.email.prepared);
      setSuccess(res.email?.sent ? 'Interview scheduled and invitation emailed to the candidate.' : 'Interview scheduled.');
      await load();
      await refreshSelected(selected.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to schedule interview'); }
    finally { setBusy(false); }
  };

  const saveFeedback = async (iv: Interview) => {
    const f = feedback[iv.id] || { text: iv.feedback, rating: iv.rating ? String(iv.rating) : '', status: iv.status };
    try {
      await apiFetch(`/api/hiring/interviews/${iv.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: f.status, feedback: f.text, rating: f.rating ? Number(f.rating) : null }),
      });
      setSuccess('Interview feedback saved.');
      await load();
      if (selected) await refreshSelected(selected.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save feedback'); }
  };

  const convert = async () => {
    if (!selected) return;
    if (!window.confirm(`Convert ${selected.full_name} to an employee starting ${formatUkDate(convertForm.startDate)}?`)) return;
    setBusy(true); setError(null); setPreparedEmail(null);
    try {
      const res = await apiFetch<{
        employeeId: number; employeeCode: string; username: string;
        invite: { sent: boolean; prepared: { to: string; subject: string; text: string } | null } | null;
        offerDocumentId: number | null;
      }>(`/api/hiring/candidates/${selected.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({
          startDate: convertForm.startDate,
          salaryGbp: convertForm.salaryGbp ? Number(convertForm.salaryGbp) : null,
          probationMonths: convertForm.probationMonths ? Number(convertForm.probationMonths) : null,
          sendInvite: convertForm.sendInvite,
          generateOfferLetter: convertForm.generateOfferLetter,
          workLocation: convertForm.workLocation, noticePeriod: convertForm.noticePeriod,
          hoursPerWeek: convertForm.hoursPerWeek ? Number(convertForm.hoursPerWeek) : null,
        }),
      });
      if (res.invite?.prepared) setPreparedEmail(res.invite.prepared);
      setSuccess(
        `${selected.full_name} is now employee ${res.employeeCode} (username: ${res.username}).` +
        (res.invite?.sent ? ' Invite link emailed.' : res.invite ? ' Invite email is ready below to copy and send.' : '') +
        (res.offerDocumentId ? ' Offer letter saved to their documents.' : '')
      );
      await load();
      await refreshSelected(selected.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Conversion failed'); }
    finally { setBusy(false); }
  };

  const addTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTemplate.trim()) return;
    await apiFetch('/api/employees/onboarding/templates', {
      method: 'POST',
      body: JSON.stringify({ title: newTemplate.trim(), sortOrder: templates.length + 1, isRequired: true }),
    });
    setNewTemplate('');
    await load();
  };

  if (loading && candidates.length === 0 && openings.length === 0) return <LoadingSpinner label="Loading hiring pipeline..." />;

  const q = search.trim().toLowerCase();
  const visible = candidates.filter((c) => !q || [c.full_name, c.email, c.job_title, c.department_name, c.opening_title, c.source]
    .some((v) => String(v ?? '').toLowerCase().includes(q)));

  return (
    <div>
      <PageHeader
        title="Hiring & Onboarding"
        subtitle="Job openings, candidate pipeline, interviews and new-starter onboarding in one place"
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpeningModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-50">
              <Briefcase className="w-4 h-4" /> New Opening
            </button>
            <button type="button" onClick={() => setCandidateModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg btn-brand text-sm font-semibold">
              <Plus className="w-4 h-4" /> Add Candidate
            </button>
          </div>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      {preparedEmail && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm">
          <div className="font-semibold text-amber-900 mb-1">Prepared email (copy and send — SMTP is not configured yet)</div>
          <div className="text-xs text-amber-800 mb-2">To: {preparedEmail.to} • Subject: {preparedEmail.subject}</div>
          <textarea readOnly rows={9} value={preparedEmail.text} aria-label="Prepared email" className="w-full px-3 py-2 border border-amber-200 rounded-lg text-xs bg-white" onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => navigator.clipboard?.writeText(preparedEmail.text)} className="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">Copy email</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-5">
        {([['pipeline', 'Candidate Pipeline'], ['openings', `Job Openings (${openings.length})`], ['interviews', `Upcoming Interviews (${interviews.length})`], ['onboarding', 'Onboarding']] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${tab === key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search candidates..."
          aria-label="Search candidates" className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white w-full sm:w-64 sm:ml-auto" />
      </div>

      {tab === 'pipeline' && (
        visible.length === 0 ? (
          <EmptyState title="No candidates yet" description="Add your first candidate, or create a job opening and add candidates against it." />
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
            {STAGES.map((stage) => {
              const inStage = visible.filter((c) => c.stage === stage.key);
              return (
                <section key={stage.key} aria-label={`${stage.label} candidates`} className="w-64 shrink-0">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    {stage.label} <span className="ml-1 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700">{inStage.length}</span>
                  </h2>
                  <div className="space-y-2.5 min-h-24 rounded-xl bg-slate-50/70 border border-slate-100 p-2">
                    {inStage.map((c) => (
                      <article key={c.id} className="bg-white rounded-xl border border-slate-200 p-3 shadow-xs">
                        <button type="button" onClick={() => openCandidate(c)} className="text-left w-full">
                          <div className="font-semibold text-sm text-slate-900 hover:text-brand">{c.full_name}</div>
                          <div className="text-xs text-slate-500">{c.job_title || c.opening_title || 'No role'}{c.department_name ? ` • ${c.department_name}` : ''}</div>
                          <div className="text-xs text-slate-400 truncate">{c.email}</div>
                        </button>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-slate-500">
                          {c.rating ? <span className="inline-flex items-center gap-0.5"><Star className="w-3 h-3 text-amber-500" /> {c.rating}/5</span> : null}
                          {c.salary_expectation_gbp ? <span>{formatGbp(c.salary_expectation_gbp)}</span> : null}
                          {c.source ? <span>{c.source}</span> : null}
                          {c.next_interview_at ? (
                            <span className="inline-flex items-center gap-0.5 text-blue-700">
                              <CalendarClock className="w-3 h-3" /> {formatDateTime(c.next_interview_at)}
                            </span>
                          ) : null}
                        </div>
                        {c.converted_employee_id ? (
                          <button type="button" onClick={() => navigate(`/admin/employees/${c.converted_employee_id}`)}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
                            <CheckCircle2 className="w-3.5 h-3.5" /> View employee <ArrowRight className="w-3 h-3" />
                          </button>
                        ) : (
                          <select aria-label={`Move ${c.full_name} to stage`} value={c.stage}
                            onChange={(e) => setStage(c, e.target.value)}
                            className="mt-2 w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs bg-white">
                            {STAGES.filter((s) => s.key !== 'hired').map((s) => <option key={s.key} value={s.key}>Move to: {s.label}</option>)}
                          </select>
                        )}
                      </article>
                    ))}
                    {inStage.length === 0 && <p className="text-[11px] text-slate-400 text-center py-3">No candidates</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )
      )}

      {tab === 'openings' && (
        openings.length === 0 ? <EmptyState title="No job openings yet" description="Create an opening, then add candidates against it." /> : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {openings.map((o) => (
              <article key={o.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{o.title}</h3>
                  <StatusBadge status={o.status} />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {o.department_name || 'No department'}{o.location ? ` • ${o.location}` : ''} • {o.employment_type.replace(/_/g, ' ')} • {o.openings_count} position(s)
                </p>
                {(o.salary_min_gbp || o.salary_max_gbp) && (
                  <p className="text-xs text-slate-600 mt-1">{formatGbp(o.salary_min_gbp)} – {formatGbp(o.salary_max_gbp)} per year</p>
                )}
                {o.description && <p className="text-xs text-slate-500 mt-2 line-clamp-3">{o.description}</p>}
                <div className="flex items-center justify-between mt-3">
                  <span className="text-xs font-medium text-slate-600">{o.candidate_count} candidate(s)</span>
                  <div className="flex gap-2">
                    <select aria-label={`Opening status for ${o.title}`} value={o.status}
                      onChange={async (e) => { await apiFetch(`/api/hiring/openings/${o.id}`, { method: 'PUT', body: JSON.stringify({ status: e.target.value }) }); await load(); }}
                      className="px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white">
                      {['draft', 'open', 'on_hold', 'filled', 'closed'].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                    </select>
                    <button type="button"
                      onClick={() => { setCandForm((f) => ({ ...f, openingId: String(o.id), jobTitle: o.title })); setCandidateModal(true); }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium">
                      Add candidate
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {tab === 'interviews' && (
        interviews.length === 0 ? <EmptyState title="No upcoming interviews" description="Open a candidate and schedule an interview from their profile." /> : (
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
            {interviews.map((iv) => (
              <div key={iv.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-slate-900">{iv.candidate_name} — {iv.title}</div>
                  <div className="text-xs text-slate-500">
                    {iv.candidate_job_title || ''} • {iv.interview_type.replace(/_/g, ' ')} • {iv.duration_minutes} mins
                    {iv.interviewers ? ` • with ${iv.interviewers}` : ''}{iv.location_or_link ? ` • ${iv.location_or_link}` : ''}
                  </div>
                </div>
                <span className="text-sm font-medium text-blue-700 whitespace-nowrap">{formatDateTime(iv.scheduled_at)}</span>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'onboarding' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Employee Onboarding Pipeline</h2>
            <div className="divide-y divide-slate-100">
              {employees.map((e) => (
                <div key={e.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{e.full_name} ({e.employee_code})</div>
                    <div className="text-xs text-slate-500">
                      Start: {formatUkDate(e.start_date)} • {e.department_name || 'No Dept'} • {e.onboarding_done || 0}/{e.onboarding_total || 0} checklist items
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={e.onboarding_status} />
                    <button type="button" onClick={() => navigate(`/admin/employees/${e.id}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-xs font-medium text-slate-700">
                      Manage <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Onboarding Checklist Template</h2>
            <p className="text-xs text-slate-500 mb-3">Applied automatically to new employees, including converted candidates.</p>
            <form onSubmit={addTemplate} className="flex gap-2 mb-4">
              <input value={newTemplate} onChange={(e) => setNewTemplate(e.target.value)} placeholder="New checklist step..."
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">Add</button>
            </form>
            <div className="space-y-2">
              {templates.map((t, idx) => (
                <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 text-xs">
                  <span className="text-slate-800">{idx + 1}. {t.title}</span>
                  <button type="button" aria-label={`Delete template ${t.title}`}
                    onClick={async () => { await apiFetch(`/api/employees/onboarding/templates/${t.id}`, { method: 'DELETE' }); await load(); }}
                    className="text-slate-400 hover:text-rose-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Add candidate */}
      <Modal open={candidateModal} onClose={() => setCandidateModal(false)} title="Add Candidate" maxWidth="max-w-2xl">
        <form onSubmit={addCandidate} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>Full name *</label><input required value={candForm.fullName} onChange={(e) => setCandForm({ ...candForm, fullName: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Email *</label><input required type="email" value={candForm.email} onChange={(e) => setCandForm({ ...candForm, email: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Phone</label><input value={candForm.phone} onChange={(e) => setCandForm({ ...candForm, phone: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Job opening</label>
            <select value={candForm.openingId} onChange={(e) => setCandForm({ ...candForm, openingId: e.target.value })} className={inputCls}>
              <option value="">No opening (general candidate)</option>
              {openings.map((o) => <option key={o.id} value={o.id}>{o.title}{o.department_name ? ` — ${o.department_name}` : ''}</option>)}
            </select></div>
          <div><label className={labelCls}>Job title</label><input value={candForm.jobTitle} onChange={(e) => setCandForm({ ...candForm, jobTitle: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Department</label>
            <select value={candForm.departmentId} onChange={(e) => setCandForm({ ...candForm, departmentId: e.target.value })} className={inputCls}>
              <option value="">From opening / none</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></div>
          <div><label className={labelCls}>Source (e.g. Indeed, referral)</label><input value={candForm.source} onChange={(e) => setCandForm({ ...candForm, source: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Salary expectation (£ per year)</label><input type="number" min={0} value={candForm.salaryExpectationGbp} onChange={(e) => setCandForm({ ...candForm, salaryExpectationGbp: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Notice period</label><input value={candForm.noticePeriod} onChange={(e) => setCandForm({ ...candForm, noticePeriod: e.target.value })} placeholder="e.g. 1 month" className={inputCls} /></div>
          <div><label className={labelCls}>Right-to-work notes</label><input value={candForm.rightToWorkNotes} onChange={(e) => setCandForm({ ...candForm, rightToWorkNotes: e.target.value })} placeholder="e.g. UK citizen / share code checked" className={inputCls} /></div>
          <div className="sm:col-span-2"><label className={labelCls}>Summary / CV highlights</label>
            <textarea rows={3} value={candForm.summary} onChange={(e) => setCandForm({ ...candForm, summary: e.target.value })} className={inputCls} /></div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setCandidateModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg btn-brand text-sm font-semibold disabled:opacity-60">{busy ? 'Adding…' : 'Add Candidate'}</button>
          </div>
        </form>
      </Modal>

      {/* New opening */}
      <Modal open={openingModal} onClose={() => setOpeningModal(false)} title="New Job Opening" maxWidth="max-w-2xl">
        <form onSubmit={addOpening} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>Job title *</label><input required value={openingForm.title} onChange={(e) => setOpeningForm({ ...openingForm, title: e.target.value })} className={inputCls} /></div>
          <div><label className={labelCls}>Department</label>
            <select value={openingForm.departmentId} onChange={(e) => setOpeningForm({ ...openingForm, departmentId: e.target.value })} className={inputCls}>
              <option value="">No department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></div>
          <div><label className={labelCls}>Location</label><input value={openingForm.location} onChange={(e) => setOpeningForm({ ...openingForm, location: e.target.value })} placeholder="e.g. London (hybrid)" className={inputCls} /></div>
          <div><label className={labelCls}>Employment type</label>
            <select value={openingForm.employmentType} onChange={(e) => setOpeningForm({ ...openingForm, employmentType: e.target.value })} className={inputCls}>
              {['full_time', 'part_time', 'contract', 'intern', 'temporary'].map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select></div>
          <div><label className={labelCls}>Number of positions</label><input type="number" min={1} value={openingForm.openingsCount} onChange={(e) => setOpeningForm({ ...openingForm, openingsCount: e.target.value })} className={inputCls} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={labelCls}>Salary from (£)</label><input type="number" min={0} value={openingForm.salaryMinGbp} onChange={(e) => setOpeningForm({ ...openingForm, salaryMinGbp: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Salary to (£)</label><input type="number" min={0} value={openingForm.salaryMaxGbp} onChange={(e) => setOpeningForm({ ...openingForm, salaryMaxGbp: e.target.value })} className={inputCls} /></div>
          </div>
          <div className="sm:col-span-2"><label className={labelCls}>Description</label>
            <textarea rows={3} value={openingForm.description} onChange={(e) => setOpeningForm({ ...openingForm, description: e.target.value })} className={inputCls} /></div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setOpeningModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg btn-brand text-sm font-semibold disabled:opacity-60">{busy ? 'Creating…' : 'Create Opening'}</button>
          </div>
        </form>
      </Modal>

      {/* Candidate detail */}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${selected.full_name} — ${selected.job_title || 'Candidate'}` : 'Candidate'} maxWidth="max-w-3xl">
        {selected && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.stage} />
              <span className="text-slate-500">{selected.email}{selected.phone ? ` • ${selected.phone}` : ''}</span>
              {selected.salary_expectation_gbp ? <span className="text-slate-500">• expects {formatGbp(selected.salary_expectation_gbp)}</span> : null}
              {selected.notice_period ? <span className="text-slate-500">• notice: {selected.notice_period}</span> : null}
            </div>
            {selected.summary && <p className="text-slate-600 whitespace-pre-wrap">{selected.summary}</p>}
            {selected.right_to_work_notes && <p className="text-xs text-slate-500">Right to work: {selected.right_to_work_notes}</p>}

            {!selected.converted_employee_id && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-medium text-slate-600" htmlFor="candidate-stage">Stage</label>
                <select id="candidate-stage" value={selected.stage} onChange={(e) => setStage(selected, e.target.value)}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm bg-white">
                  {STAGES.filter((s) => s.key !== 'hired').map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <label className="text-xs font-medium text-slate-600" htmlFor="candidate-rating">Rating</label>
                <select id="candidate-rating" value={selected.rating ?? ''}
                  onChange={async (e) => {
                    await apiFetch(`/api/hiring/candidates/${selected.id}`, { method: 'PUT', body: JSON.stringify({ rating: e.target.value ? Number(e.target.value) : null }) });
                    await load(); await refreshSelected(selected.id);
                  }}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="">Not rated</option>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                </select>
              </div>
            )}

            <section aria-label="Interviews">
              <h3 className="font-semibold text-slate-900 mb-2">Interviews</h3>
              {candidateInterviews.length === 0 && <p className="text-xs text-slate-500 mb-2">No interviews scheduled yet.</p>}
              <div className="space-y-3 mb-3">
                {candidateInterviews.map((iv) => {
                  const f = feedback[iv.id] || { text: iv.feedback, rating: iv.rating ? String(iv.rating) : '', status: iv.status };
                  return (
                    <div key={iv.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">{iv.title} • {iv.interview_type.replace(/_/g, ' ')}</span>
                        <span className="text-blue-700 font-medium">{formatDateTime(iv.scheduled_at)}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {iv.duration_minutes} mins{iv.interviewers ? ` • with ${iv.interviewers}` : ''}{iv.location_or_link ? ` • ${iv.location_or_link}` : ''}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2 mt-2">
                        <input value={f.text} placeholder="Interview feedback..."
                          aria-label={`Feedback for ${iv.title}`}
                          onChange={(e) => setFeedback({ ...feedback, [iv.id]: { ...f, text: e.target.value } })}
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs" />
                        <select aria-label="Interview rating" value={f.rating}
                          onChange={(e) => setFeedback({ ...feedback, [iv.id]: { ...f, rating: e.target.value } })}
                          className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                          <option value="">Rating</option>
                          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}/5</option>)}
                        </select>
                        <select aria-label="Interview status" value={f.status}
                          onChange={(e) => setFeedback({ ...feedback, [iv.id]: { ...f, status: e.target.value } })}
                          className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                          {['scheduled', 'completed', 'cancelled', 'no_show'].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                        </select>
                        <button type="button" onClick={() => saveFeedback(iv)} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">Save</button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {!selected.converted_employee_id && (
                <form onSubmit={scheduleInterview} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-50 border border-slate-100 p-3">
                  <div><label className={labelCls}>Interview title</label><input value={interviewForm.title} onChange={(e) => setInterviewForm({ ...interviewForm, title: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Date & time *</label><input required type="datetime-local" value={interviewForm.scheduledAt} onChange={(e) => setInterviewForm({ ...interviewForm, scheduledAt: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Format</label>
                    <select value={interviewForm.interviewType} onChange={(e) => setInterviewForm({ ...interviewForm, interviewType: e.target.value })} className={inputCls}>
                      {['video', 'phone', 'in_person', 'assessment', 'other'].map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
                    </select></div>
                  <div><label className={labelCls}>Duration (minutes)</label><input type="number" min={5} step={5} value={interviewForm.durationMinutes} onChange={(e) => setInterviewForm({ ...interviewForm, durationMinutes: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Location / meeting link</label><input value={interviewForm.locationOrLink} onChange={(e) => setInterviewForm({ ...interviewForm, locationOrLink: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Interviewers</label><input value={interviewForm.interviewers} onChange={(e) => setInterviewForm({ ...interviewForm, interviewers: e.target.value })} placeholder="e.g. Priya (HR), Tom (Manager)" className={inputCls} /></div>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={interviewForm.sendInviteEmail} onChange={(e) => setInterviewForm({ ...interviewForm, sendInviteEmail: e.target.checked })} />
                    <Mail className="w-3.5 h-3.5" /> Email invitation to candidate
                  </label>
                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg btn-brand text-sm font-semibold disabled:opacity-60">
                      <CalendarClock className="w-4 h-4 inline mr-1" /> Schedule Interview
                    </button>
                  </div>
                </form>
              )}
            </section>

            <section aria-label="Notes">
              <h3 className="font-semibold text-slate-900 mb-2">Notes & Feedback Trail</h3>
              <div className="flex gap-2 mb-3">
                <input value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Add a note about this candidate..."
                  aria-label="New candidate note" className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } }} />
                <button type="button" onClick={addNote} className="px-3 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium">Add</button>
              </div>
              <ul className="space-y-2">
                {notes.map((n) => (
                  <li key={String(n.id)} className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
                    <div className="text-slate-800">{String(n.note)}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{String(n.author_name)} • {formatDateTime(String(n.created_at))}</div>
                  </li>
                ))}
                {notes.length === 0 && <li className="text-xs text-slate-500">No notes yet.</li>}
              </ul>
            </section>

            {selected.converted_employee_id ? (
              <button type="button" onClick={() => navigate(`/admin/employees/${selected.converted_employee_id}`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">
                <CheckCircle2 className="w-4 h-4" /> Hired — view employee record
              </button>
            ) : isAdmin ? (
              <section aria-label="Convert to employee" className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <h3 className="font-semibold text-slate-900 mb-1 flex items-center gap-1.5"><UserPlus className="w-4 h-4 text-emerald-700" /> Hire this candidate</h3>
                <p className="text-xs text-slate-500 mb-3">
                  Creates the employee record and login account, emails a secure set-password invite link
                  (never a plain password), starts onboarding, and can file the offer letter.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div><label className={labelCls}>Start date *</label><input type="date" value={convertForm.startDate} onChange={(e) => setConvertForm({ ...convertForm, startDate: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Salary (£ / year)</label><input type="number" min={0} value={convertForm.salaryGbp} onChange={(e) => setConvertForm({ ...convertForm, salaryGbp: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Probation (months)</label><input type="number" min={0} max={24} value={convertForm.probationMonths} onChange={(e) => setConvertForm({ ...convertForm, probationMonths: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Work location</label><input value={convertForm.workLocation} onChange={(e) => setConvertForm({ ...convertForm, workLocation: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Notice period</label><input value={convertForm.noticePeriod} onChange={(e) => setConvertForm({ ...convertForm, noticePeriod: e.target.value })} className={inputCls} /></div>
                  <div><label className={labelCls}>Hours / week</label><input type="number" min={0} step="0.5" value={convertForm.hoursPerWeek} onChange={(e) => setConvertForm({ ...convertForm, hoursPerWeek: e.target.value })} className={inputCls} /></div>
                </div>
                <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-600">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={convertForm.sendInvite} onChange={(e) => setConvertForm({ ...convertForm, sendInvite: e.target.checked })} /> Email portal invite link</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={convertForm.generateOfferLetter} onChange={(e) => setConvertForm({ ...convertForm, generateOfferLetter: e.target.checked })} /> Generate & file offer letter PDF</label>
                </div>
                <button type="button" onClick={convert} disabled={busy}
                  className="mt-3 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60">
                  {busy ? 'Hiring…' : 'Convert to Employee'}
                </button>
              </section>
            ) : (
              <p className="text-xs text-slate-500">Only an admin can convert a candidate to an employee.</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
