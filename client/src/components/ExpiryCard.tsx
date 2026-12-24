import { Link } from 'react-router-dom';
import { ShieldAlert, ShieldCheck, ArrowRight } from 'lucide-react';
import { formatUkDate } from '../api/client';

export interface ExpiryItem {
  employeeId: number;
  employeeName: string;
  employeeCode: string | null;
  kind: 'visa' | 'passport' | 'probation';
  label: string;
  date: string;
  daysLeft: number;
  urgency: 'overdue' | 'due30' | 'due90' | 'later';
}

const URGENCY_STYLE: Record<ExpiryItem['urgency'], { chip: string; row: string; text: string }> = {
  overdue: { chip: 'bg-rose-600 text-white', row: 'border-rose-200 bg-rose-50/60', text: 'text-rose-700' },
  due30: { chip: 'bg-rose-100 text-rose-700', row: 'border-rose-200 bg-rose-50/40', text: 'text-rose-700' },
  due90: { chip: 'bg-amber-100 text-amber-800', row: 'border-amber-200 bg-amber-50/50', text: 'text-amber-800' },
  later: { chip: 'bg-emerald-100 text-emerald-700', row: 'border-slate-200 bg-white', text: 'text-emerald-700' },
};

export function expiryWhen(item: ExpiryItem): string {
  if (item.daysLeft < 0) return `${Math.abs(item.daysLeft)} day${item.daysLeft === -1 ? '' : 's'} overdue`;
  if (item.daysLeft === 0) return 'Expires today';
  if (item.daysLeft === 1) return 'Tomorrow';
  return `In ${item.daysLeft} days`;
}

/**
 * Colour-coded visa / passport / probation expiry list.
 * Admin variant links each row to the employee record; employee variant
 * shows the signed-in person's own dates.
 */
export function ExpiryCard({
  items,
  variant,
}: {
  items: ExpiryItem[];
  variant: 'admin' | 'mine';
}) {
  if (variant === 'mine' && items.length === 0) return null;

  const overdue = items.filter((x) => x.urgency === 'overdue').length;
  const soon = items.filter((x) => x.urgency === 'due30').length;

  return (
    <section
      aria-label={variant === 'admin' ? 'Expiries needing attention' : 'My important dates'}
      className={`card p-4 sm:p-5 mb-6 ${overdue > 0 ? 'border-rose-300' : soon > 0 ? 'border-amber-300' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
          {items.length > 0 && variant === 'admin' ? (
            <ShieldAlert className={`w-5 h-5 ${overdue > 0 ? 'text-rose-600' : 'text-amber-500'}`} aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-5 h-5 text-emerald-600" aria-hidden="true" />
          )}
          {variant === 'admin' ? 'Visa, passport & probation expiries' : 'My important dates'}
        </h2>
        {variant === 'admin' && (
          <Link to="/approvals" className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
            Open in Approvals & send reminders <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
      <p className="text-xs text-slate-500 mb-3">
        {variant === 'admin'
          ? overdue > 0
            ? `${overdue} overdue — right-to-work re-check needed now. Red = overdue or within 30 days, amber = within 90 days.`
            : 'Red = within 30 days, amber = within 90 days. Click a name to open the employee record.'
          : 'Your visa, passport and probation dates. Tell HR early if anything is about to expire.'}
      </p>

      {items.length === 0 ? (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3">
          ✓ Nothing expiring in the next 90 days. Keep visa and passport dates filled in on employee records and
          warnings will appear here in good time.
        </p>
      ) : (
        <ul className="grid sm:grid-cols-2 gap-2">
          {items.map((item) => {
            const style = URGENCY_STYLE[item.urgency];
            const content = (
              <>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 truncate">
                    {variant === 'admin' ? item.employeeName : item.label}
                    {variant === 'admin' && item.employeeCode ? (
                      <span className="text-slate-400 font-medium"> · {item.employeeCode}</span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-slate-600 truncate">
                    {variant === 'admin' ? `${item.label} · ` : ''}
                    {formatUkDate(item.date)}
                  </span>
                </span>
                <span className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${style.chip}`}>
                  {expiryWhen(item)}
                </span>
              </>
            );
            const className = `flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${style.row}`;
            return (
              <li key={`${item.employeeId}-${item.kind}`}>
                {variant === 'admin' ? (
                  <Link to={`/people/${item.employeeId}`} className={`${className} hover:shadow-sm transition`}>
                    {content}
                  </Link>
                ) : (
                  <div className={className}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
