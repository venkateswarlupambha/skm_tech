import React from 'react';
import { X, AlertCircle, CheckCircle2, Info, Loader2, Inbox } from 'lucide-react';

const BADGE_VARIANTS: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  clocked_in: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  clocked_out: 'bg-slate-100 text-slate-700 border-slate-200',
  official: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  login_success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Logged In': 'bg-emerald-50 text-emerald-700 border-emerald-200',

  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  in_progress: 'bg-blue-50 text-blue-700 border-blue-200',
  submitted: 'bg-blue-50 text-blue-700 border-blue-200',
  pending_review: 'bg-amber-50 text-amber-700 border-amber-200',
  requires_info: 'bg-amber-50 text-amber-700 border-amber-200',
  on_break: 'bg-amber-50 text-amber-700 border-amber-200',
  late: 'bg-amber-50 text-amber-700 border-amber-200',
  early_departure: 'bg-amber-50 text-amber-700 border-amber-200',
  on_hold: 'bg-amber-50 text-amber-700 border-amber-200',
  waiting_for_admin: 'bg-amber-50 text-amber-700 border-amber-200',
  waiting_for_employee: 'bg-blue-50 text-blue-700 border-blue-200',
  open: 'bg-blue-50 text-blue-700 border-blue-200',
  scheduled: 'bg-blue-50 text-blue-700 border-blue-200',
  assigned: 'bg-blue-50 text-blue-700 border-blue-200',
  viewed: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  login: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  downloaded: 'bg-emerald-50 text-emerald-700 border-emerald-200',

  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  overdue: 'bg-rose-50 text-rose-700 border-rose-200',
  absent: 'bg-rose-50 text-rose-700 border-rose-200',
  suspended: 'bg-rose-50 text-rose-700 border-rose-200',
  terminated: 'bg-rose-50 text-rose-700 border-rose-200',
  expired: 'bg-rose-50 text-rose-700 border-rose-200',
  login_failed: 'bg-rose-50 text-rose-700 border-rose-200',
  account_locked: 'bg-rose-50 text-rose-700 border-rose-200',
  account_disabled: 'bg-rose-50 text-rose-700 border-rose-200',
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',

  inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  archived: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
  closed: 'bg-slate-100 text-slate-600 border-slate-200',
  not_submitted: 'bg-slate-100 text-slate-600 border-slate-200',
  'No Login Recorded': 'bg-slate-100 text-slate-600 border-slate-200',
  'Logged Out': 'bg-slate-100 text-slate-700 border-slate-200',
  'Account Disabled': 'bg-rose-50 text-rose-700 border-rose-200',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = BADGE_VARIANTS[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  const text = label || status.replace(/_/g, ' ');
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize whitespace-nowrap ${cls}`}>
      {text}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className="text-[22px] sm:text-[26px] leading-tight font-bold text-slate-900 tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-1 max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  tone = 'slate',
  onClick,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo';
  onClick?: () => void;
}) {
  const toneMap = {
    slate: 'border-slate-200 bg-white',
    blue: 'border-blue-200 bg-blue-50/40',
    emerald: 'border-emerald-200 bg-emerald-50/40',
    amber: 'border-amber-200 bg-amber-50/40',
    rose: 'border-rose-200 bg-rose-50/40',
    indigo: 'border-indigo-200 bg-indigo-50/40',
  };
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left rounded-2xl border p-4 sm:p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition ${toneMap[tone]} ${
        onClick ? 'hover:shadow-[0_8px_24px_-12px_rgba(16,24,40,0.25)] hover:-translate-y-px cursor-pointer' : ''
      }`}
    >
      <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">{label}</div>
      <div className="mt-1.5 text-[26px] leading-none font-bold text-slate-900 tracking-tight">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </Tag>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`bg-white rounded-t-3xl sm:rounded-3xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.35)] border border-slate-200 w-full ${maxWidth} max-h-[92dvh] flex flex-col pb-[env(safe-area-inset-bottom)]`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 -m-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function AlertBanner({
  type = 'info',
  message,
  onDismiss,
}: {
  type?: 'error' | 'success' | 'info';
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const styles = {
    error: 'bg-rose-50 border-rose-200 text-rose-800',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    info: 'bg-blue-50 border-blue-200 text-blue-800',
  };
  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;
  return (
    <div role={type === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm mb-4 ${styles[type]}`}>
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 mt-0.5 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss message" className="opacity-70 hover:opacity-100 p-1 -m-1">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function LoadingSpinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center py-12 text-slate-500 gap-2.5 text-sm">
      <Loader2 className="w-5 h-5 animate-spin text-brand" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center py-12 px-6 border border-dashed border-slate-300 rounded-2xl bg-white">
      <div className="mx-auto mb-3 w-11 h-11 rounded-full bg-brand-soft flex items-center justify-center" aria-hidden="true">
        <Inbox className="w-5 h-5 text-brand" />
      </div>
      <div className="text-sm font-semibold text-slate-800">{title}</div>
      {description && <div className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">{description}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-xl bg-slate-200/70 ${className}`} />;
}
