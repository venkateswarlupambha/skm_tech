import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FlaskConical, Lock, X } from 'lucide-react';
import { apiFetch, formatGbp } from '../../api/client';
import { AlertBanner, LoadingSpinner, PageHeader } from '../../components/UI';
import { formatPriceGbp, planById } from '../../config/plans';

interface DemoCheckout {
  note?: string;
  session?: string;
  plan?: string;
  interval?: string;
  seats?: number;
  pricePerEmployeePerMonthGbp?: number;
}

/**
 * Local mock checkout shown when Stripe keys are not configured.
 * Mirrors the real Stripe Checkout step so the whole billing flow
 * can be tested end-to-end with no live keys and no real charge.
 */
export function DemoCheckoutPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const session = searchParams.get('session') || '';
  const [data, setData] = useState<DemoCheckout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<DemoCheckout>(`/api/company/billing/demo-checkout?session=${encodeURIComponent(session)}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'This demo checkout session is not valid.'));
  }, [session]);

  const confirm = async () => {
    setBusy(true); setError(null);
    try {
      await apiFetch('/api/company/billing/demo-checkout/confirm', {
        method: 'POST',
        body: JSON.stringify({ session }),
      });
      navigate('/billing?checkout=success', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm the demo subscription.');
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/company/billing/demo-checkout/cancel', {
        method: 'POST',
        body: JSON.stringify({ session }),
      });
    } catch { /* cancelling is best-effort */ }
    navigate('/billing?checkout=cancelled', { replace: true });
  };

  if (!data && !error) return <LoadingSpinner label="Loading demo checkout…" />;

  const plan = planById(data?.plan);
  const seats = Math.max(1, data?.seats || 1);
  const price = data?.pricePerEmployeePerMonthGbp
    ?? (data?.interval === 'monthly' ? plan.monthlyPriceGbp : plan.annualPriceGbp);
  const months = data?.interval === 'monthly' ? 1 : 12;

  return (
    <div className="max-w-xl mx-auto">
      <PageHeader title="Demo checkout" subtitle="Stripe is not configured on this server, so this is a local test checkout." />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      {data && (
        <section className="card p-6" aria-label="Demo checkout summary">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <FlaskConical className="w-5 h-5 shrink-0" />
            <p><strong>Test mode — no real payment.</strong> Confirming activates the subscription in demo mode so you can test the full flow.</p>
          </div>
          <dl className="mt-6 space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Plan</dt><dd className="font-semibold">{plan.name}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Billing</dt><dd className="font-semibold capitalize">{data.interval || 'annual'}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Seats</dt><dd className="font-semibold">{seats} employee{seats === 1 ? '' : 's'}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Price</dt><dd className="font-semibold">{formatPriceGbp(price)} / employee / month</dd></div>
            <div className="flex justify-between border-t border-slate-100 pt-3 text-base">
              <dt className="font-semibold">Total today (demo)</dt>
              <dd className="font-extrabold">{formatGbp(price * seats * months)}</dd>
            </div>
          </dl>
          <div className="mt-6 grid gap-2">
            <button type="button" disabled={busy} onClick={confirm} className="btn-primary w-full !py-3">
              <Lock className="w-4 h-4" /> {busy ? 'Confirming…' : 'Confirm demo subscription'}
            </button>
            <button type="button" disabled={busy} onClick={cancel} className="btn-secondary w-full">
              <X className="w-4 h-4" /> Cancel and go back
            </button>
          </div>
          <p className="mt-4 text-xs text-slate-500 text-center">
            With live Stripe keys configured, this step is Stripe Checkout and card details never touch this server.
          </p>
        </section>
      )}
    </div>
  );
}

export function DemoPortalPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cancelSubscription = async () => {
    setBusy(true); setError(null);
    try {
      await apiFetch('/api/company/billing/demo-portal/cancel', { method: 'POST' });
      setSuccess('Demo subscription cancelled. Your data is safe; you can subscribe again any time.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel the demo subscription.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto">
      <PageHeader title="Demo billing portal" subtitle="Stripe is not configured, so card and invoice management runs in local test mode." />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <section className="card p-6" aria-label="Demo portal actions">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <FlaskConical className="w-5 h-5 shrink-0" />
          <p><strong>Test mode.</strong> With live Stripe keys, this opens the Stripe Customer Portal for cards, invoices and cancellation.</p>
        </div>
        <div className="mt-6 grid gap-2">
          <Link to="/billing" className="btn-primary w-full !py-3">Change plan</Link>
          <button type="button" disabled={busy} onClick={cancelSubscription} className="btn-secondary w-full !text-rose-700">
            {busy ? 'Cancelling…' : 'Cancel demo subscription'}
          </button>
          <button type="button" onClick={() => navigate('/billing')} className="btn-secondary w-full">
            Back to Company &amp; billing
          </button>
        </div>
      </section>
    </div>
  );
}
