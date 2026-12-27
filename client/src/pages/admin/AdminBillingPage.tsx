import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Building2, CalendarClock, CheckCircle2, CreditCard, Download,
  ExternalLink, FlaskConical, Receipt, Users,
} from 'lucide-react';
import { apiFetch, formatGbp, formatUkDate } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { AlertBanner, LoadingSpinner, PageHeader } from '../../components/UI';
import { PLANS, PlanInfo, formatPriceGbp, planById } from '../../config/plans';

interface BillingData {
  company?: { id?: number; name?: string; slug?: string; plan?: string; status?: string };
  plan?: string;
  interval?: string;
  billingInterval?: string;
  subscriptionStatus?: string;
  subscription_status?: string;
  status?: string;
  trialEndsAt?: string | null;
  trial_ends_at?: string | null;
  currentPeriodEnd?: string | null;
  current_period_end?: string | null;
  employeeCount?: number;
  employee_count?: number;
  seats?: number;
  employeeLimit?: number | null;
  employee_limit?: number | null;
  stripeConfigured?: boolean;
  demoMode?: boolean;
  freeMode?: boolean;
  portalAvailable?: boolean;
  note?: string;
  warnings?: string[];
  plans?: PlanInfo[];
  invoices?: Array<{ id?: string; invoiceId?: string; number?: string; amountGbp?: number; amount?: number; status?: string; createdAt?: string; hostedInvoiceUrl?: string; url?: string }>;
}

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  trialing: { label: 'Free trial', tone: 'bg-blue-50 text-blue-700 border-blue-200' },
  active: { label: 'Active', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  past_due: { label: 'Payment past due', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  canceled: { label: 'Cancelled', tone: 'bg-rose-50 text-rose-700 border-rose-200' },
  cancelled: { label: 'Cancelled', tone: 'bg-rose-50 text-rose-700 border-rose-200' },
  incomplete: { label: 'Payment incomplete', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  none: { label: 'No subscription', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export function AdminBillingPage() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [billing, setBilling] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(
    searchParams.get('checkout') === 'success'
      ? 'Thanks — your subscription is being confirmed. This page will show the latest status.'
      : null,
  );
  const [interval, setBillingInterval] = useState<'annual' | 'monthly'>('annual');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [deactivating, setDeactivating] = useState(false);
  const isOwner = user?.roleName === 'owner';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ billing?: BillingData } & BillingData>('/api/company/billing');
      const data = res.billing || res;
      setBilling(data);
      const iv = (data.interval || data.billingInterval || '').toLowerCase();
      if (iv === 'monthly' || iv === 'annual') setBillingInterval(iv);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load billing details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const plans = billing?.plans && billing.plans.length > 0 ? billing.plans : PLANS;
  const planId = (billing?.plan || billing?.company?.plan || user?.company?.plan || 'growth').toLowerCase();
  const currentPlan = plans.find((p) => p.id === planId) || planById(planId);
  const status = (billing?.subscriptionStatus || billing?.subscription_status || billing?.status || 'none').toLowerCase();
  const statusInfo = STATUS_LABELS[status] || STATUS_LABELS.none;
  const employeeCount = billing?.employeeCount ?? billing?.employee_count ?? billing?.seats ?? user?.company?.employeeCount ?? 0;
  const employeeLimit = billing?.employeeLimit ?? billing?.employee_limit ?? currentPlan.employeeLimit;
  const trialEndsAt = billing?.trialEndsAt || billing?.trial_ends_at;
  const periodEnd = billing?.currentPeriodEnd || billing?.current_period_end;
  const demoMode = Boolean(billing?.demoMode) || billing?.stripeConfigured === false;
  const companyName = billing?.company?.name || user?.company?.name || 'Your company';
  const usagePct = employeeLimit ? Math.min(100, Math.round((employeeCount / employeeLimit) * 100)) : 0;
  const seatsBilled = Math.max(1, employeeCount);
  const currentPrice = interval === 'annual' ? currentPlan.annualPriceGbp : currentPlan.monthlyPriceGbp;

  const startCheckout = async (targetPlan: string) => {
    setError(null); setSuccess(null); setBusy(`checkout-${targetPlan}`);
    try {
      const res = await apiFetch<{ url?: string; checkoutUrl?: string }>('/api/company/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ plan: targetPlan, interval }),
      });
      const url = res.url || res.checkoutUrl;
      if (url) {
        // Demo mode returns an API URL; show our friendly mock checkout instead.
        const demo = url.match(/demo-checkout\?session=([^&]+)/);
        if (demo) {
          navigate(`/billing/demo-checkout?session=${demo[1]}`);
        } else {
          window.location.href = url;
        }
        return;
      }
      setSuccess('Subscription updated.');
      await Promise.all([load(), refreshUser()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start checkout.');
    } finally {
      setBusy(null);
    }
  };

  const openPortal = async () => {
    setError(null); setBusy('portal');
    try {
      const res = await apiFetch<{ url?: string; portalUrl?: string }>('/api/company/billing/portal', { method: 'POST' });
      const url = res.url || res.portalUrl;
      if (url) {
        if (url.includes('demo-portal')) {
          navigate('/billing/demo-portal');
        } else {
          window.location.href = url;
        }
        return;
      }
      setError('The billing portal is not available yet. Subscribe to a plan first.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the billing portal.');
    } finally {
      setBusy(null);
    }
  };

  const demoAction = async (action: 'cancel' | 'reactivate') => {
    setError(null); setSuccess(null); setBusy(`demo-${action}`);
    try {
      if (action === 'cancel') {
        await apiFetch('/api/company/billing/demo-portal/cancel', { method: 'POST' });
      } else {
        await startCheckout(planId);
        return;
      }
      setSuccess(action === 'cancel' ? 'Demo subscription cancelled.' : 'Demo subscription reactivated.');
      await Promise.all([load(), refreshUser()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That action is not available in demo mode.');
    } finally {
      setBusy(null);
    }
  };

  const deactivate = async () => {
    if (confirmName.trim() !== companyName) {
      setError(`Type your company name exactly (“${companyName}”) to confirm deactivation.`);
      return;
    }
    setError(null); setDeactivating(true);
    try {
      await apiFetch('/api/company/deactivate', {
        method: 'POST',
        body: JSON.stringify({ confirmCompanyName: confirmName.trim() }),
      });
      await logout();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not deactivate the company.');
      setDeactivating(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading billing…" />;

  const dataSections = (
    <>
      <section className="card p-6" aria-label="Export your data">
        <h2 className="font-bold">Your data, always yours</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Download your company's employees, leave, documents list, payslips list and candidates as
          a JSON file. Passwords and file contents are never included.
        </p>
        <button type="button" onClick={() => { window.location.href = '/api/company/export'; }} className="btn-secondary mt-4 w-full">
          <Download className="w-4 h-4" /> Export company data
        </button>
      </section>

      {isOwner && (
        <section className="rounded-2xl border border-rose-200 bg-rose-50/50 p-6" aria-label="Deactivate company">
          <h2 className="font-bold text-rose-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> Deactivate company
          </h2>
          <p className="text-sm text-rose-800/80 mt-1.5">
            Everyone will be signed out and nobody will be able to sign in. Export your data first{billing?.freeMode ? '. ' : ', '}
            {billing?.freeMode ? '' : 'and cancel your subscription in the billing portal. '}To confirm, type your company name exactly.
          </p>
          <label htmlFor="confirm-company" className="label mt-4 !text-rose-900">Company name</label>
          <input
            id="confirm-company"
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            placeholder={companyName}
            className="input"
          />
          <button
            type="button"
            disabled={deactivating || confirmName.trim() !== companyName}
            onClick={deactivate}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[10px] bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {deactivating ? 'Deactivating…' : 'Deactivate company'}
          </button>
        </section>
      )}
    </>
  );

  if (billing?.freeMode) {
    return (
      <div>
        <PageHeader title="Company" subtitle="Your company's plan and data." />
        <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
        <div className="grid lg:grid-cols-3 gap-4">
          <section className="card p-6 lg:col-span-2" aria-label="Your plan">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0"><CheckCircle2 className="w-5 h-5 text-emerald-600" /></span>
              <div>
                <h2 className="text-xl font-bold">Free plan</h2>
                <p className="text-sm text-slate-500">{companyName}</p>
              </div>
            </div>
            <p className="mt-4 text-[15px] text-slate-700 leading-relaxed">
              Teamware is free right now. Every feature is included, with unlimited employees.
              There is no card on file and nothing is charged.
            </p>
            <ul className="mt-5 grid sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm text-slate-700">
              {['Unlimited employees', 'Hiring & onboarding', 'Approvals & reminders', 'Attendance, rota & timesheets', 'Leave & holidays', 'Documents & payslips', 'Reports & audit log', 'Historical CSV import'].map((f) => (
                <li key={f} className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />{f}</li>
              ))}
            </ul>
            <p className="mt-5 text-sm text-slate-500">
              <span className="font-semibold text-slate-700">{billing.employeeCount ?? 0}</span> employees in your company.
            </p>
          </section>
          <div className="space-y-4">
            {dataSections}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Company & billing"
        subtitle="Your plan, seats, invoices and payment details. Only the company owner can change billing."
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      {searchParams.get('checkout') === 'cancelled' && (
        <AlertBanner type="info" message="Checkout was cancelled — nothing was charged and your plan is unchanged." />
      )}

      {demoMode && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900 mb-4" role="status">
          <FlaskConical className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Demo billing mode.</strong> Stripe keys are not configured on this server, so checkout
            runs through a local test flow — no real card is charged. Add your Stripe keys in the server
            environment to take live payments (see the README setup steps).
          </div>
        </div>
      )}

      {/* Server warnings, minus ones a dedicated banner below already explains. */}
      {(() => {
        const cancelled = status === 'canceled' || status === 'cancelled';
        const shown = (billing?.warnings ?? []).filter((w) => !(demoMode && /demo mode/i.test(w)) && !(cancelled && /^Subscription cancel/i.test(w)));
        return shown.length > 0 && status !== 'past_due' ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900 mb-4" role="status">
            {shown.map((w) => <p key={w}>{w}</p>)}
          </div>
        ) : null;
      })()}
      {status === 'past_due' && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900 mb-4" role="alert">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Your last payment didn't go through.</strong> Your team can keep working during the
            grace period, but please update your card in the billing portal to avoid interruption.
          </div>
        </div>
      )}
      {(status === 'canceled' || status === 'cancelled') && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-900 mb-4" role="alert">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Your subscription is cancelled.</strong> Your data is safe and everyone can still
            sign in, but you can't add new employees until you subscribe again.
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        <section className="card p-6 lg:col-span-2" aria-label="Current subscription">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-500">
                <Building2 className="w-4 h-4" /> {companyName}
                {billing?.company?.slug && <span className="text-slate-400 font-normal">· {billing.company.slug}</span>}
              </div>
              <div className="mt-2 flex items-center gap-3 flex-wrap">
                <span className="text-2xl font-bold tracking-tight">{currentPlan.name} plan</span>
                <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusInfo.tone}`}>
                  {statusInfo.label}
                </span>
                {demoMode && (
                  <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-amber-50 text-amber-800 border-amber-200">
                    Demo mode
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 mt-1.5">
                {formatPriceGbp(currentPrice)} per employee / month, billed {interval}
                {' · '}about {formatGbp(currentPrice * seatsBilled)}/month for {seatsBilled} seat{seatsBilled === 1 ? '' : 's'}
              </p>
              <div className="mt-3 space-y-1 text-sm text-slate-600">
                {status === 'trialing' && trialEndsAt && (
                  <p className="flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-slate-400" />
                    Free trial ends <strong className="text-slate-900">{formatUkDate(trialEndsAt)}</strong> — subscribe before then to keep adding employees.
                  </p>
                )}
                {periodEnd && status !== 'trialing' && (
                  <p className="flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-slate-400" />
                    {status === 'canceled' || status === 'cancelled' ? 'Access until' : 'Renews'}{' '}
                    <strong className="text-slate-900">{formatUkDate(periodEnd)}</strong>
                  </p>
                )}
              </div>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-brand-soft flex items-center justify-center shrink-0" aria-hidden="true">
              <CreditCard className="w-5 h-5 text-brand" />
            </span>
          </div>

          <div className="mt-6">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-slate-400" /> Seats used
              </span>
              <span className="text-slate-500">
                <strong className="text-slate-900">{employeeCount}</strong>
                {employeeLimit ? ` of ${employeeLimit} employees` : ' employees · unlimited'}
              </span>
            </div>
            {employeeLimit && (
              <div className="mt-2 h-2.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={usagePct} aria-valuemin={0} aria-valuemax={100} aria-label="Seat usage">
                <div
                  className={`h-full rounded-full transition-all ${usagePct >= 90 ? 'bg-rose-500' : usagePct >= 70 ? 'bg-amber-500' : 'bg-brand'}`}
                  style={{ width: `${usagePct}%` }}
                />
              </div>
            )}
            {employeeLimit && employeeCount >= employeeLimit && (
              <p className="mt-2 text-sm text-rose-700">You've reached your plan's employee limit. Upgrade below to add more people.</p>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-[17px]">Choose your plan</h2>
            <div className="inline-flex p-1 rounded-full bg-slate-100 border border-slate-200" role="group" aria-label="Billing period">
              <button
                type="button"
                aria-pressed={interval === 'annual'}
                onClick={() => setBillingInterval('annual')}
                className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold cursor-pointer transition ${interval === 'annual' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
              >
                Annual · save ~17%
              </button>
              <button
                type="button"
                aria-pressed={interval === 'monthly'}
                onClick={() => setBillingInterval('monthly')}
                className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold cursor-pointer transition ${interval === 'monthly' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
              >
                Monthly
              </button>
            </div>
          </div>

          <div className="mt-4 grid sm:grid-cols-3 gap-3">
            {plans.map((option) => {
              const current = option.id === planId && (status === 'active' || status === 'trialing' || status === 'past_due');
              const price = interval === 'annual' ? option.annualPriceGbp : option.monthlyPriceGbp;
              return (
                <div key={option.id} className={`rounded-2xl border p-4 flex flex-col ${current ? 'border-brand bg-brand-soft/40' : 'border-slate-200 bg-white'}`}>
                  <div className="font-bold">{option.name}</div>
                  <div className="mt-1">
                    <span className="text-2xl font-extrabold tracking-tight">{formatPriceGbp(price)}</span>
                    <span className="text-xs text-slate-500"> / employee / month</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {option.employeeLimit ? `Up to ${option.employeeLimit} employees` : 'Unlimited employees'}
                  </div>
                  <ul className="mt-3 space-y-1.5 text-[13px] text-slate-600 flex-1">
                    {option.features.slice(0, 5).map((f) => (
                      <li key={f} className="flex gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />{f}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={!isOwner || busy !== null || (current && status === 'active')}
                    onClick={() => startCheckout(option.id)}
                    className={`${current && status === 'active' ? 'btn-secondary' : 'btn-primary'} mt-4 w-full !py-2 text-[13px]`}
                    title={!isOwner ? 'Only the company owner can change billing' : undefined}
                  >
                    {busy === `checkout-${option.id}`
                      ? 'Opening checkout…'
                      : current && status === 'active'
                        ? <><CheckCircle2 className="w-4 h-4" /> Current plan</>
                        : status === 'trialing' || status === 'none' || status === 'canceled' || status === 'cancelled'
                          ? `Subscribe to ${option.name}`
                          : `Switch to ${option.name}`}
                  </button>
                </div>
              );
            })}
          </div>
          {!isOwner && (
            <p className="mt-3 text-[13px] text-slate-500">Only the company owner can change the plan or payment method.</p>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" disabled={!isOwner || busy !== null} onClick={openPortal} className="btn-secondary">
              <ExternalLink className="w-4 h-4" />
              {busy === 'portal' ? 'Opening…' : 'Manage card, invoices & cancellation'}
            </button>
            {demoMode && isOwner && status !== 'canceled' && status !== 'cancelled' && (
              <button type="button" disabled={busy !== null} onClick={() => demoAction('cancel')} className="btn-secondary !text-rose-700">
                Cancel demo subscription
              </button>
            )}
            {demoMode && isOwner && (status === 'canceled' || status === 'cancelled') && (
              <button type="button" disabled={busy !== null} onClick={() => demoAction('reactivate')} className="btn-secondary">
                Reactivate demo subscription
              </button>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Payments are handled securely by Stripe{demoMode ? ' once live keys are configured' : ''}. We never see or store your card details.
          </p>
        </section>

        <div className="space-y-4">
          <section className="card p-6" aria-label="Invoices">
            <h2 className="font-bold flex items-center gap-2"><Receipt className="w-4 h-4 text-slate-400" /> Invoices</h2>
            {billing?.invoices && billing.invoices.length > 0 ? (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {billing.invoices.map((inv, i) => (
                  <li key={inv.invoiceId || inv.id || i} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-medium truncate">{inv.number || inv.invoiceId || 'Invoice'}</span>
                      <span className="block text-xs text-slate-500">
                        {inv.createdAt ? formatUkDate(inv.createdAt) : ''} {inv.status ? `· ${inv.status}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold">{formatGbp(inv.amountGbp ?? inv.amount ?? 0)}</span>
                      {(inv.hostedInvoiceUrl || inv.url) && (
                        <a href={inv.hostedInvoiceUrl || inv.url} target="_blank" rel="noreferrer" className="text-brand font-semibold hover:underline text-[13px]">
                          View
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600 mt-1.5">
                No invoices yet. Once you subscribe, invoices appear here and in the Stripe billing portal.
              </p>
            )}
            <button type="button" disabled={!isOwner || busy !== null} onClick={openPortal} className="btn-secondary mt-4 w-full">
              <ExternalLink className="w-4 h-4" /> Open billing portal
            </button>
          </section>

          {dataSections}
        </div>
      </div>
    </div>
  );
}
