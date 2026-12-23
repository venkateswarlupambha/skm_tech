import React, { useState } from 'react';
import { apiFetch } from '../../../api/client';
import { AlertBanner, Modal } from '../../../components/UI';
import {
  btnPrimary, btnSecondary, Candidate, EMPLOYMENT_TYPES, Field, inputCls, JobOpening, localInputToIso, Option,
  SOURCES, Stage, STAGES, Stars,
} from './hiringShared';

const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

// ---------------- Job opening ----------------
export function JobFormModal({
  open, onClose, onSaved, job, departments, employees,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  job?: JobOpening | null;
  departments: Option[];
  employees: Option[];
}) {
  const [f, setF] = useState(() => ({
    title: job?.title ?? '',
    departmentId: job?.department_id ? String(job.department_id) : '',
    location: job?.location ?? '',
    employmentType: job?.employment_type ?? 'full_time',
    openingsCount: String(job?.openings_count ?? 1),
    status: job?.status ?? 'open',
    salaryMin: job?.salary_min != null ? String(job.salary_min) : '',
    salaryMax: job?.salary_max != null ? String(job.salary_max) : '',
    hiringManagerEmployeeId: job?.hiring_manager_employee_id ? String(job.hiring_manager_employee_id) : '',
    targetDate: job?.target_date ?? '',
    description: job?.description ?? '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = {
        title: f.title,
        departmentId: f.departmentId ? Number(f.departmentId) : null,
        location: f.location,
        employmentType: f.employmentType,
        openingsCount: Number(f.openingsCount) || 1,
        status: f.status,
        salaryMin: numOrNull(f.salaryMin),
        salaryMax: numOrNull(f.salaryMax),
        hiringManagerEmployeeId: f.hiringManagerEmployeeId ? Number(f.hiringManagerEmployeeId) : null,
        targetDate: f.targetDate || null,
        description: f.description,
      };
      await apiFetch(job ? `/api/hiring/jobs/${job.id}` : '/api/hiring/jobs', {
        method: job ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the job opening');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={job ? 'Edit job opening' : 'New job opening'} maxWidth="max-w-2xl">
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Field label="Job title" required>
            <input autoFocus required minLength={2} className={inputCls} value={f.title} placeholder="e.g. Customer Support Executive"
              onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
        </div>
        <Field label="Department">
          <select className={inputCls} value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>
            <option value="">— Not set —</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Location">
          <input className={inputCls} value={f.location} placeholder="e.g. London / Remote" onChange={(e) => setF({ ...f, location: e.target.value })} />
        </Field>
        <Field label="Employment type">
          <select className={inputCls} value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value })}>
            {EMPLOYMENT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Number of positions" hint="The job is marked Filled automatically once this many people are hired.">
          <input type="number" min={1} className={inputCls} value={f.openingsCount} onChange={(e) => setF({ ...f, openingsCount: e.target.value })} />
        </Field>
        <Field label="Salary from">
          <input type="number" min={0} className={inputCls} value={f.salaryMin} onChange={(e) => setF({ ...f, salaryMin: e.target.value })} />
        </Field>
        <Field label="Salary to">
          <input type="number" min={0} className={inputCls} value={f.salaryMax} onChange={(e) => setF({ ...f, salaryMax: e.target.value })} />
        </Field>
        <Field label="Hiring manager">
          <select className={inputCls} value={f.hiringManagerEmployeeId} onChange={(e) => setF({ ...f, hiringManagerEmployeeId: e.target.value })}>
            <option value="">— Not set —</option>
            {employees.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Target hire date">
          <input type="date" className={inputCls} value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} />
        </Field>
        <Field label="Status">
          <select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as JobOpening['status'] })}>
            <option value="open">Open — accepting candidates</option>
            <option value="draft">Draft — not yet open</option>
            <option value="on_hold">On hold</option>
            <option value="filled">Filled</option>
            <option value="closed">Closed</option>
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Job description">
            <textarea rows={4} className={inputCls} value={f.description} placeholder="Responsibilities, requirements, benefits…"
              onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
        </div>
        <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button type="submit" className={btnPrimary} disabled={saving}>{saving ? 'Saving…' : job ? 'Save changes' : 'Create job opening'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Candidate ----------------
export function CandidateFormModal({
  open, onClose, onSaved, candidate, jobs, defaultJobId, defaultStage,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (id?: number) => void;
  candidate?: Candidate | null;
  jobs: JobOpening[];
  defaultJobId?: number | null;
  defaultStage?: Stage;
}) {
  const [f, setF] = useState(() => ({
    fullName: candidate?.full_name ?? '',
    email: candidate?.email ?? '',
    phone: candidate?.phone ?? '',
    jobOpeningId: candidate?.job_opening_id ? String(candidate.job_opening_id) : defaultJobId ? String(defaultJobId) : '',
    currentTitle: candidate?.current_title ?? '',
    experienceYears: candidate?.experience_years != null ? String(candidate.experience_years) : '',
    expectedSalary: candidate?.expected_salary != null ? String(candidate.expected_salary) : '',
    source: candidate?.source ?? 'referral',
    stage: candidate?.stage ?? defaultStage ?? 'new',
    rating: candidate?.rating ?? 0,
    notes: candidate?.notes ?? '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        fullName: f.fullName,
        email: f.email,
        phone: f.phone,
        jobOpeningId: f.jobOpeningId ? Number(f.jobOpeningId) : null,
        currentTitle: f.currentTitle,
        experienceYears: numOrNull(f.experienceYears),
        expectedSalary: numOrNull(f.expectedSalary),
        source: f.source,
        rating: f.rating,
        notes: f.notes,
      };
      if (!candidate) body.stage = f.stage;
      const res = await apiFetch<{ candidate: { id: number } }>(
        candidate ? `/api/hiring/candidates/${candidate.id}` : '/api/hiring/candidates',
        { method: candidate ? 'PUT' : 'POST', body: JSON.stringify(body) }
      );
      onSaved(res.candidate?.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the candidate');
    } finally {
      setSaving(false);
    }
  };

  const openJobs = jobs.filter((j) => j.status === 'open' || j.status === 'on_hold' || j.id === candidate?.job_opening_id);

  return (
    <Modal open={open} onClose={onClose} title={candidate ? 'Edit candidate' : 'Add candidate'} maxWidth="max-w-2xl">
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Full name" required>
          <input autoFocus required minLength={2} className={inputCls} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        </Field>
        <Field label="Applying for">
          <select className={inputCls} value={f.jobOpeningId} onChange={(e) => setF({ ...f, jobOpeningId: e.target.value })}>
            <option value="">— General application —</option>
            {openJobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
        </Field>
        <Field label="Email" hint="Needed later if you convert them to an employee.">
          <input type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Phone">
          <input className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Current job title">
          <input className={inputCls} value={f.currentTitle} onChange={(e) => setF({ ...f, currentTitle: e.target.value })} />
        </Field>
        <Field label="Years of experience">
          <input type="number" min={0} step="0.5" className={inputCls} value={f.experienceYears} onChange={(e) => setF({ ...f, experienceYears: e.target.value })} />
        </Field>
        <Field label="Expected salary">
          <input type="number" min={0} className={inputCls} value={f.expectedSalary} onChange={(e) => setF({ ...f, expectedSalary: e.target.value })} />
        </Field>
        <Field label="Where did they come from?">
          <select className={inputCls} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            {SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
        {!candidate && (
          <Field label="Starting stage">
            <select className={inputCls} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as Stage })}>
              {STAGES.filter((s) => s.key !== 'hired').map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="Your rating">
          <div className="py-1.5"><Stars value={f.rating} onChange={(v) => setF({ ...f, rating: v })} size="w-5 h-5" /></div>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes">
            <textarea rows={3} className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
        </div>
        <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button type="submit" className={btnPrimary} disabled={saving}>{saving ? 'Saving…' : candidate ? 'Save changes' : 'Add candidate'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Interview ----------------
export function InterviewFormModal({
  open, onClose, onSaved, candidateId, candidateName, employees,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  candidateId: number;
  candidateName: string;
  employees: Option[];
}) {
  const tomorrow10 = (() => {
    const d = new Date(Date.now() + 86400_000);
    d.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
  })();
  const [f, setF] = useState({ scheduledAt: tomorrow10, durationMinutes: '45', mode: 'video', interviewerEmployeeId: '', location: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/hiring/candidates/${candidateId}/interviews`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledAt: localInputToIso(f.scheduledAt),
          durationMinutes: Number(f.durationMinutes) || 45,
          mode: f.mode,
          interviewerEmployeeId: f.interviewerEmployeeId ? Number(f.interviewerEmployeeId) : null,
          location: f.location,
        }),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule the interview');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Schedule interview — ${candidateName}`}>
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Date & time" required>
          <input type="datetime-local" required className={inputCls} value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} />
        </Field>
        <Field label="Duration (minutes)">
          <input type="number" min={5} max={480} className={inputCls} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} />
        </Field>
        <Field label="Type">
          <select className={inputCls} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            <option value="video">Video call</option>
            <option value="phone">Phone</option>
            <option value="in_person">In person</option>
          </select>
        </Field>
        <Field label="Interviewer">
          <select className={inputCls} value={f.interviewerEmployeeId} onChange={(e) => setF({ ...f, interviewerEmployeeId: e.target.value })}>
            <option value="">— Not set —</option>
            {employees.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={f.mode === 'in_person' ? 'Address / room' : 'Meeting link or phone number'}>
            <input className={inputCls} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
          </Field>
        </div>
        <p className="sm:col-span-2 text-xs text-slate-500">
          Candidates in <b>New</b> or <b>Screening</b> move to <b>Interview</b> automatically.
        </p>
        <div className="sm:col-span-2 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button type="submit" className={btnPrimary} disabled={saving}>{saving ? 'Scheduling…' : 'Schedule interview'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Convert to employee ----------------
export function ConvertModal({
  open, onClose, onDone, candidate, departments, employees,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (employeeId: number) => void;
  candidate: Candidate;
  departments: Option[];
  employees: Option[];
}) {
  const suggestedUser = candidate.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 40);
  const [f, setF] = useState({
    email: candidate.email,
    jobTitle: candidate.job_title ?? candidate.current_title ?? '',
    departmentId: '',
    managerEmployeeId: '',
    employmentType: 'full_time',
    startDate: new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10),
    createAccount: true,
    username: suggestedUser,
    password: '',
    roleName: 'employee',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ employeeId: number }>(`/api/hiring/candidates/${candidate.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({
          email: f.email || undefined,
          jobTitle: f.jobTitle,
          departmentId: f.departmentId ? Number(f.departmentId) : null,
          managerEmployeeId: f.managerEmployeeId ? Number(f.managerEmployeeId) : null,
          employmentType: f.employmentType,
          startDate: f.startDate,
          createAccount: f.createAccount,
          username: f.createAccount ? f.username : undefined,
          password: f.createAccount ? f.password : undefined,
          roleName: f.roleName,
        }),
      });
      onDone(res.employeeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the employee');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Hire ${candidate.full_name} as an employee`} maxWidth="max-w-2xl">
      <p className="text-sm text-slate-600 mb-4">
        This creates their employee record, applies your onboarding checklist, and (optionally) a login so they can use the employee portal.
      </p>
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Work email" required>
          <input type="email" required className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Job title">
          <input className={inputCls} value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} />
        </Field>
        <Field label="Department">
          <select className={inputCls} value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>
            <option value="">— Not set —</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Reports to">
          <select className={inputCls} value={f.managerEmployeeId} onChange={(e) => setF({ ...f, managerEmployeeId: e.target.value })}>
            <option value="">— Not set —</option>
            {employees.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Employment type">
          <select className={inputCls} value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value })}>
            {EMPLOYMENT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Start date" required>
          <input type="date" required className={inputCls} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <label className="sm:col-span-2 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={f.createAccount} onChange={(e) => setF({ ...f, createAccount: e.target.checked })} />
          Create a login for the employee portal
        </label>
        {f.createAccount && (
          <>
            <Field label="Username" required>
              <input required minLength={3} className={inputCls} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
            </Field>
            <Field label="Temporary password" required hint="At least 8 characters. They must change it on first login.">
              <input type="text" required minLength={8} className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            </Field>
            <Field label="Role">
              <select className={inputCls} value={f.roleName} onChange={(e) => setF({ ...f, roleName: e.target.value })}>
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
          </>
        )}
        <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button type="submit" className={btnPrimary} disabled={saving}>{saving ? 'Creating…' : 'Create employee'}</button>
        </div>
      </form>
    </Modal>
  );
}
