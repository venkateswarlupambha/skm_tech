import React from 'react';
import { Star } from 'lucide-react';

export type Stage = 'new' | 'screening' | 'interview' | 'offer' | 'hired' | 'rejected';

export const STAGES: { key: Stage; label: string; hint: string; dot: string; ring: string }[] = [
  { key: 'new', label: 'New', hint: 'Just applied or added', dot: 'bg-slate-400', ring: 'border-t-slate-400' },
  { key: 'screening', label: 'Screening', hint: 'CV review / phone screen', dot: 'bg-sky-500', ring: 'border-t-sky-500' },
  { key: 'interview', label: 'Interview', hint: 'Interviews in progress', dot: 'bg-indigo-500', ring: 'border-t-indigo-500' },
  { key: 'offer', label: 'Offer', hint: 'Offer sent, awaiting answer', dot: 'bg-amber-500', ring: 'border-t-amber-500' },
  { key: 'hired', label: 'Hired', hint: 'Accepted — convert to employee', dot: 'bg-emerald-500', ring: 'border-t-emerald-500' },
  { key: 'rejected', label: 'Rejected', hint: 'Not moving forward', dot: 'bg-rose-400', ring: 'border-t-rose-400' },
];

export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label])) as Record<Stage, string>;

export const SOURCES: { key: string; label: string }[] = [
  { key: 'referral', label: 'Employee referral' },
  { key: 'website', label: 'Company website' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'job_board', label: 'Job board' },
  { key: 'agency', label: 'Recruitment agency' },
  { key: 'walk_in', label: 'Walk-in' },
  { key: 'other', label: 'Other' },
];
export const SOURCE_LABEL = Object.fromEntries(SOURCES.map((s) => [s.key, s.label])) as Record<string, string>;

export const EMPLOYMENT_TYPES: { key: string; label: string }[] = [
  { key: 'full_time', label: 'Full-time' },
  { key: 'part_time', label: 'Part-time' },
  { key: 'contract', label: 'Contract' },
  { key: 'intern', label: 'Intern' },
  { key: 'temporary', label: 'Temporary' },
];

export interface JobOpening {
  id: number;
  title: string;
  department_id: number | null;
  department_name: string | null;
  location: string;
  employment_type: string;
  openings_count: number;
  status: 'draft' | 'open' | 'on_hold' | 'closed' | 'filled';
  description: string;
  salary_min: number | null;
  salary_max: number | null;
  hiring_manager_employee_id: number | null;
  hiring_manager_name: string | null;
  target_date: string | null;
  candidate_count: number;
  active_count: number;
  hired_count: number;
  created_at: string;
}

export interface Candidate {
  id: number;
  job_opening_id: number | null;
  job_title: string | null;
  full_name: string;
  email: string;
  phone: string;
  current_title: string;
  experience_years: number | null;
  expected_salary: number | null;
  source: string;
  stage: Stage;
  rating: number;
  notes: string;
  rejection_reason: string;
  employee_id: number | null;
  stage_changed_at: string;
  next_interview_at: string | null;
  created_at: string;
}

export interface Interview {
  id: number;
  candidate_id: number;
  candidate_name?: string;
  job_title?: string | null;
  scheduled_at: string;
  duration_minutes: number;
  interviewer_employee_id: number | null;
  interviewer_name: string | null;
  mode: 'in_person' | 'phone' | 'video';
  location: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no_show';
  feedback: string;
  rating: number;
}

export interface Activity {
  id: number;
  activity_type: string;
  content: string;
  actor_name: string;
  created_at: string;
}

export interface Option {
  id: number;
  name: string;
}

export const inputCls =
  'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 bg-white';
export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer';
export const btnSecondary =
  'inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 cursor-pointer';

export function Field({ label, hint, children, required }: { label: string; hint?: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-700 mb-1">
        {label} {required && <span className="text-rose-500">*</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

export function Stars({ value, onChange, size = 'w-4 h-4' }: { value: number; onChange?: (v: number) => void; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Rating ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!onChange}
          onClick={(e) => {
            e.stopPropagation();
            onChange?.(n === value ? 0 : n);
          }}
          className={onChange ? 'cursor-pointer' : 'cursor-default'}
          title={onChange ? `Rate ${n}` : undefined}
        >
          <Star className={`${size} ${n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
        </button>
      ))}
    </span>
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="w-8 h-8 shrink-0 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">
      {initials(name)}
    </span>
  );
}

export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000));
}

export function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
}

export function money(n: number | null | undefined): string {
  if (n == null) return '';
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(n);
}

/** Converts a datetime-local input value ("YYYY-MM-DDTHH:mm", browser local time) to ISO. */
export function localInputToIso(v: string): string {
  return new Date(v).toISOString();
}
