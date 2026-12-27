import crypto from 'node:crypto';
import type { DB } from '../db/database.js';
import type { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import {
  PLANS,
  isCompanyPlan,
  periodTotalGbp,
  publicPlans,
  type BillingInterval,
  type CompanyPlan,
} from '../config/plans.js';
import { countEmployees, getCompanyById, trialExpired, type CompanyRow } from './companyService.js';
import { runWithRlsBypass, runWithTenant } from '../db/tenantContext.js';
import { HttpError } from '../middleware/errorHandler.js';

const FREE_MODE_MESSAGE = 'Teamware is free right now, so there is nothing to pay. Every feature is already included.';

/**
 * Stripe Billing (Phase 3). Implemented directly against the Stripe REST API
 * with fetch + manual webhook signature verification (no SDK dependency).
 * Keys come from env only (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
 * STRIPE_PRICE_*) and are never logged or returned.
 *
 * Demo mode: when STRIPE_SECRET_KEY is absent, checkout/portal run a local,
 * clearly-labelled mock flow so the whole journey is testable end-to-end
 * without a Stripe account. Demo state lives in billing_events; activating a
 * demo checkout flips the company to subscription_status='active' exactly
 * like a real webhook would.
 */

export function stripeConfigured(config: AppConfig): boolean {
  return Boolean(config.stripeSecretKey);
}
/** Free mode: no Stripe and not explicitly in demo mode — no charges, no limits. */
export function freeMode(config: AppConfig): boolean {
  return !stripeConfigured(config) && config.freeMode === true;
}
export function demoMode(config: AppConfig): boolean {
  return !stripeConfigured(config) && !freeMode(config);
}

export function priceIdFor(config: AppConfig, plan: CompanyPlan, interval: BillingInterval): string {
  return config.stripePrices?.[`${plan}_${interval}`] || '';
}

export function planForPriceId(
  config: AppConfig,
  priceId: string
): { plan: CompanyPlan; interval: BillingInterval } | null {
  if (!priceId) return null;
  for (const plan of ['starter', 'growth', 'business'] as CompanyPlan[]) {
    for (const interval of ['monthly', 'annual'] as BillingInterval[]) {
      if (priceIdFor(config, plan, interval) === priceId) return { plan, interval };
    }
  }
  return null;
}

const STRIPE_API = 'https://api.stripe.com/v1';

/** Form-encoded Stripe API call. Throws with Stripe's error message on failure. */
export async function stripeRequest(
  config: AppConfig,
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, string> = {}
): Promise<any> {
  const body = new URLSearchParams(params);
  const res = await fetch(`${STRIPE_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.stripeSecretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: method === 'POST' ? body.toString() : undefined,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(json?.error?.message || `Stripe request failed (${res.status})`), {
      status: 502,
    });
  }
  return json;
}

function appUrl(config: AppConfig): string {
  return (config.appPublicUrl || config.appOrigin || 'http://localhost:5173').replace(/\/$/, '');
}

async function recordBillingEvent(
  db: DB,
  companyId: number | null,
  eventType: string,
  payload: Record<string, unknown>,
  eventId?: string
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO billing_events (company_id, event_id, event_type, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT (event_id) DO NOTHING`
    )
    .run(companyId, eventId ?? null, eventType, JSON.stringify(payload), nowIso());
  return Number((res as any).changes ?? 1) > 0;
}

export interface CheckoutResult {
  url: string;
  demoMode: boolean;
  sessionId: string;
  plan: CompanyPlan;
  interval: BillingInterval;
  seats: number;
  note?: string;
}

export async function createCheckout(
  db: DB,
  config: AppConfig,
  company: CompanyRow,
  ownerEmail: string,
  plan: CompanyPlan,
  interval: BillingInterval
): Promise<CheckoutResult> {
  if (freeMode(config)) throw new HttpError(400, FREE_MODE_MESSAGE);
  const seats = Math.max(1, await countEmployees(db, company.id));
  if (demoMode(config)) {
    const sessionId = `demo_${crypto.randomBytes(16).toString('hex')}`;
    await recordBillingEvent(db, company.id, 'demo_checkout_created', {
      sessionId,
      plan,
      interval,
      seats,
      status: 'pending',
    });
    return {
      url: `${appUrl(config)}/api/company/billing/demo-checkout?session=${sessionId}`,
      demoMode: true,
      sessionId,
      plan,
      interval,
      seats,
      note: 'Demo mode: Stripe is not configured, so this is a local mock checkout. No payment is taken.',
    };
  }

  const priceId = priceIdFor(config, plan, interval);
  if (!priceId) {
    throw Object.assign(
      new Error(
        `Stripe price for ${plan}/${interval} is not configured (set STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}).`
      ),
      { status: 400 }
    );
  }
  let customerId = company.stripe_customer_id;
  if (!customerId) {
    const customer = await stripeRequest(config, 'POST', '/customers', {
      email: ownerEmail,
      name: company.name,
      'metadata[company_id]': String(company.id),
    });
    customerId = customer.id;
    await db
      .prepare(`UPDATE companies SET stripe_customer_id = ?, updated_at = ? WHERE id = ?`)
      .run(customerId, nowIso(), company.id);
  }
  const params: Record<string, string> = {
    mode: 'subscription',
    customer: customerId,
    client_reference_id: String(company.id),
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': String(seats),
    success_url: `${appUrl(config)}/company/billing?checkout=success`,
    cancel_url: `${appUrl(config)}/company/billing?checkout=cancelled`,
    'metadata[company_id]': String(company.id),
    'metadata[plan]': plan,
    'metadata[interval]': interval,
    'subscription_data[metadata][company_id]': String(company.id),
    'subscription_data[metadata][plan]': plan,
    'subscription_data[metadata][interval]': interval,
    allow_promotion_codes: 'true',
  };
  // Carry over the remaining no-card trial (Stripe requires trial_end to be
  // at least 48 hours ahead; otherwise the trial simply ends at checkout).
  if (company.subscription_status === 'trialing' && company.trial_ends_at) {
    const trialEnd = Math.floor(new Date(company.trial_ends_at).getTime() / 1000);
    if (trialEnd > Math.floor(Date.now() / 1000) + 48 * 3600) {
      params['subscription_data[trial_end]'] = String(trialEnd);
    }
  }
  const session = await stripeRequest(config, 'POST', '/checkout/sessions', params);
  return { url: session.url, demoMode: false, sessionId: session.id, plan, interval, seats };
}

export async function createPortal(
  db: DB,
  config: AppConfig,
  company: CompanyRow
): Promise<{ url: string; demoMode: boolean; note?: string }> {
  if (freeMode(config)) throw new HttpError(400, FREE_MODE_MESSAGE);
  if (demoMode(config)) {
    return {
      url: `${appUrl(config)}/api/company/billing/demo-portal`,
      demoMode: true,
      note: 'Demo mode: Stripe is not configured, so this opens the local demo billing portal. No payment is taken.',
    };
  }
  if (!company.stripe_customer_id) {
    throw Object.assign(new Error('No Stripe customer yet — complete checkout first.'), { status: 400 });
  }
  const session = await stripeRequest(config, 'POST', '/billing_portal/sessions', {
    customer: company.stripe_customer_id,
    return_url: `${appUrl(config)}/company/billing`,
  });
  return { url: session.url, demoMode: false };
}

/** Demo checkout session lookup (owner's own company only). */
export async function getDemoCheckout(db: DB, companyId: number, sessionId: string) {
  const row = (await db
    .prepare(
      `SELECT payload_json FROM billing_events
       WHERE company_id = ? AND event_type = 'demo_checkout_created' ORDER BY id DESC`
    )
    .all(companyId)) as { payload_json: string }[];
  for (const r of row) {
    const payload = JSON.parse(r.payload_json);
    if (payload.sessionId === sessionId) return payload as {
      sessionId: string;
      plan: CompanyPlan;
      interval: BillingInterval;
      seats: number;
      status: string;
    };
  }
  return null;
}

function addPeriod(from: Date, interval: BillingInterval): Date {
  const d = new Date(from);
  if (interval === 'annual') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

/** Activate a subscription locally (demo checkout confirm). */
export async function activateDemoCheckout(
  db: DB,
  company: CompanyRow,
  session: { sessionId: string; plan: CompanyPlan; interval: BillingInterval; seats: number }
) {
  const now = new Date();
  const periodEnd = addPeriod(now, session.interval);
  await db
    .prepare(
      `UPDATE companies SET plan = ?, employee_limit = ?, billing_interval = ?, subscription_status = 'active',
              current_period_end = ?, seats = ?, stripe_subscription_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      session.plan,
      PLANS[session.plan].employeeLimit,
      session.interval,
      periodEnd.toISOString(),
      session.seats,
      `demo_sub_${session.sessionId.slice(5, 21)}`,
      nowIso(),
      company.id
    );
  await recordBillingEvent(db, company.id, 'demo_checkout_confirmed', { ...session, status: 'confirmed' });
  await recordBillingEvent(db, company.id, 'invoice', {
    invoiceId: `demo_inv_${crypto.randomBytes(6).toString('hex')}`,
    amountGbp: periodTotalGbp(session.plan, session.interval, session.seats),
    currency: 'gbp',
    status: 'paid',
    plan: session.plan,
    interval: session.interval,
    seats: session.seats,
    periodEnd: periodEnd.toISOString(),
    description: `Demo invoice — ${PLANS[session.plan].name} (${session.interval}), ${session.seats} employee(s). No payment taken.`,
  });
  return getCompanyById(db, company.id);
}

export async function listInvoices(db: DB, companyId: number) {
  const rows = (await db
    .prepare(
      `SELECT payload_json, created_at FROM billing_events
       WHERE company_id = ? AND event_type = 'invoice' ORDER BY id DESC LIMIT 12`
    )
    .all(companyId)) as { payload_json: string; created_at: string }[];
  return rows.map((r) => ({ ...JSON.parse(r.payload_json), createdAt: r.created_at }));
}

export async function billingSummary(db: DB, config: AppConfig, company: CompanyRow) {
  const employeeCount = await countEmployees(db, company.id);
  if (freeMode(config)) {
    return {
      freeMode: true,
      plan: company.plan,
      subscriptionStatus: 'free',
      employeeCount,
      employeeLimit: null,
      stripeConfigured: false,
      demoMode: false,
      portalAvailable: false,
      plans: publicPlans(),
      invoices: [],
      warnings: [] as string[],
      note: 'Teamware is free right now: every feature, unlimited employees, no card and no charges.',
    };
  }
  const expired = trialExpired(company);
  const warnings: string[] = [];
  if (company.subscription_status === 'past_due') {
    warnings.push('Payment failed — please update your card. Existing staff keep working during the grace period; adding employees is limited to your plan cap.');
  }
  if (expired) warnings.push('Your free trial has ended. Choose a plan to add employees; existing data and logins still work.');
  if (company.subscription_status === 'canceled') {
    warnings.push('Subscription canceled. Existing data and logins still work, but adding employees is blocked until you resubscribe.');
  }
  if (demoMode(config)) {
    warnings.push('Demo mode: Stripe is not configured (STRIPE_SECRET_KEY absent). Checkout and portal are local mocks; no payment is taken.');
  }
  return {
    plan: company.plan,
    interval: company.billing_interval,
    subscriptionStatus: expired ? 'trial_expired' : company.subscription_status,
    trialEndsAt: company.trial_ends_at,
    currentPeriodEnd: company.current_period_end,
    employeeCount,
    employeeLimit: company.employee_limit,
    seats: company.seats,
    freeMode: false,
    stripeConfigured: stripeConfigured(config),
    demoMode: demoMode(config),
    portalAvailable: demoMode(config) || Boolean(company.stripe_customer_id),
    plans: publicPlans(),
    invoices: await listInvoices(db, company.id),
    warnings,
    note: demoMode(config)
      ? 'Demo mode — no Stripe keys configured; billing actions are simulated locally and no payment is taken.'
      : 'Billing is managed by Stripe Checkout and the Stripe Customer Portal.',
  };
}

/** Verify a Stripe webhook signature header (t=...,v1=...) over the raw body. */
export function verifyStripeSignature(
  rawBody: Buffer | string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds = 300
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    })
  );
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`, 'utf8')
    .digest('hex');
  const given = parts.v1 || '';
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

function mapSubscriptionStatus(status: string): string {
  switch (status) {
    case 'trialing':
    case 'active':
    case 'past_due':
    case 'canceled':
    case 'incomplete':
      return status;
    case 'incomplete_expired':
      return 'canceled';
    case 'unpaid':
      return 'past_due';
    case 'paused':
      return 'past_due';
    default:
      return 'incomplete';
  }
}

async function findCompanyForStripe(
  db: DB,
  hints: { companyId?: string; subscriptionId?: string; customerId?: string }
): Promise<CompanyRow | undefined> {
  if (hints.companyId && /^\d+$/.test(hints.companyId)) {
    const byId = await getCompanyById(db, Number(hints.companyId));
    if (byId) return byId;
  }
  if (hints.subscriptionId) {
    const row = (await db
      .prepare(`SELECT * FROM companies WHERE stripe_subscription_id = ?`)
      .get(hints.subscriptionId)) as CompanyRow | undefined;
    if (row) return row;
  }
  if (hints.customerId) {
    return (await db
      .prepare(`SELECT * FROM companies WHERE stripe_customer_id = ?`)
      .get(hints.customerId)) as CompanyRow | undefined;
  }
  return undefined;
}

/** Sync a Stripe subscription object onto the company row. */
async function applySubscription(
  db: DB,
  config: AppConfig,
  company: CompanyRow,
  sub: any,
  fallback?: { plan?: string; interval?: string }
): Promise<void> {
  const item = sub?.items?.data?.[0];
  const priceId: string = item?.price?.id || '';
  const fromPrice = planForPriceId(config, priceId);
  const metaPlan = sub?.metadata?.plan || fallback?.plan;
  const metaInterval = sub?.metadata?.interval || fallback?.interval;
  const plan: CompanyPlan | null =
    fromPrice?.plan ?? (isCompanyPlan(metaPlan) ? metaPlan : null);
  const interval: BillingInterval | null =
    fromPrice?.interval ?? (metaInterval === 'monthly' || metaInterval === 'annual' ? metaInterval : null);
  const periodEndUnix = item?.current_period_end ?? sub?.current_period_end;
  const status = mapSubscriptionStatus(String(sub?.status || 'incomplete'));
  await db
    .prepare(
      `UPDATE companies SET
         stripe_subscription_id = COALESCE(NULLIF(?, ''), stripe_subscription_id),
         stripe_customer_id = COALESCE(NULLIF(?, ''), stripe_customer_id),
         subscription_status = ?,
         plan = COALESCE(?::text, plan),
         employee_limit = CASE WHEN ?::text IS NULL THEN employee_limit ELSE ?::int END,
         billing_interval = COALESCE(?::text, billing_interval),
         trial_ends_at = COALESCE(?::text, trial_ends_at),
         current_period_end = COALESCE(?::text, current_period_end),
         seats = COALESCE(?::int, seats),
         updated_at = ?
       WHERE id = ?`
    )
    .run(
      typeof sub?.id === 'string' ? sub.id : '',
      typeof sub?.customer === 'string' ? sub.customer : '',
      status,
      plan,
      plan,
      plan ? PLANS[plan].employeeLimit : null,
      interval,
      sub?.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
      periodEndUnix ? new Date(periodEndUnix * 1000).toISOString() : null,
      typeof item?.quantity === 'number' ? item.quantity : null,
      nowIso(),
      company.id
    );
}

/**
 * Handle a verified Stripe webhook event. Idempotent: the event id is
 * recorded in billing_events and replays are ignored. Returns a small
 * summary for logging/tests.
 */
export async function handleStripeEvent(
  db: DB,
  config: AppConfig,
  event: any
): Promise<{ handled: boolean; duplicate?: boolean; companyId?: number; type: string }> {
  const type = String(event?.type || '');
  const object = event?.data?.object ?? {};
  const eventId = typeof event?.id === 'string' ? event.id : undefined;

  // RLS: company resolution is allowlisted bypass (signature already verified
  // by the route; company unknown until Stripe ids are matched). All writes
  // below then run under that company's tenant context.
  return runWithRlsBypass('Stripe webhook company resolution', async () => {
  let company: CompanyRow | undefined;
  if (type === 'checkout.session.completed') {
    company = await findCompanyForStripe(db, {
      companyId: object.metadata?.company_id || object.client_reference_id,
      customerId: typeof object.customer === 'string' ? object.customer : undefined,
      subscriptionId: typeof object.subscription === 'string' ? object.subscription : object.subscription?.id,
    });
  } else if (type.startsWith('customer.subscription.')) {
    company = await findCompanyForStripe(db, {
      companyId: object.metadata?.company_id,
      subscriptionId: object.id,
      customerId: typeof object.customer === 'string' ? object.customer : undefined,
    });
  } else if (type.startsWith('invoice.')) {
    company = await findCompanyForStripe(db, {
      customerId: typeof object.customer === 'string' ? object.customer : undefined,
      subscriptionId: typeof object.subscription === 'string' ? object.subscription : undefined,
    });
  }

  if (eventId) {
    const fresh = await recordBillingEvent(db, company?.id ?? null, `stripe:${type}`, { eventId }, eventId);
    if (!fresh) return { handled: false, duplicate: true, companyId: company?.id, type };
  }
  if (!company) return { handled: false, type };
  const resolvedCompany = company;
  return runWithTenant(resolvedCompany.id, async () => {
  const company = resolvedCompany;

  if (type === 'checkout.session.completed') {
    let sub = typeof object.subscription === 'object' ? object.subscription : null;
    if (!sub && typeof object.subscription === 'string' && stripeConfigured(config)) {
      sub = await stripeRequest(config, 'GET', `/subscriptions/${object.subscription}`);
    }
    if (sub) {
      await applySubscription(db, config, company, sub, {
        plan: object.metadata?.plan,
        interval: object.metadata?.interval,
      });
    } else {
      // Demo/test payload without a subscription object: activate from metadata.
      const plan: CompanyPlan = isCompanyPlan(object.metadata?.plan) ? object.metadata.plan : (isCompanyPlan(company.plan) ? company.plan : 'growth');
      const interval: BillingInterval = object.metadata?.interval === 'monthly' ? 'monthly' : 'annual';
      await db
        .prepare(
          `UPDATE companies SET plan = ?, employee_limit = ?, billing_interval = ?, subscription_status = 'active',
                  stripe_customer_id = COALESCE(NULLIF(?, ''), stripe_customer_id),
                  stripe_subscription_id = COALESCE(NULLIF(?, ''), stripe_subscription_id),
                  current_period_end = ?, updated_at = ? WHERE id = ?`
        )
        .run(
          plan,
          PLANS[plan].employeeLimit,
          interval,
          typeof object.customer === 'string' ? object.customer : '',
          typeof object.subscription === 'string' ? object.subscription : '',
          addPeriod(new Date(), interval).toISOString(),
          nowIso(),
          company.id
        );
    }
  } else if (type === 'customer.subscription.updated' || type === 'customer.subscription.created') {
    await applySubscription(db, config, company, object);
  } else if (type === 'customer.subscription.deleted') {
    await db
      .prepare(`UPDATE companies SET subscription_status = 'canceled', updated_at = ? WHERE id = ?`)
      .run(nowIso(), company.id);
  } else if (type === 'invoice.paid') {
    const line = object.lines?.data?.[0];
    const periodEnd = line?.period?.end;
    await db
      .prepare(
        `UPDATE companies SET subscription_status = CASE WHEN subscription_status IN ('past_due','incomplete','trialing')
              THEN 'active' ELSE subscription_status END,
            current_period_end = COALESCE(?, current_period_end), updated_at = ? WHERE id = ?`
      )
      .run(periodEnd ? new Date(periodEnd * 1000).toISOString() : null, nowIso(), company.id);
    await recordBillingEvent(db, company.id, 'invoice', {
      invoiceId: object.id || '',
      amountGbp: typeof object.amount_paid === 'number' ? object.amount_paid / 100 : null,
      currency: object.currency || 'gbp',
      status: 'paid',
      periodEnd: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
      hostedInvoiceUrl: object.hosted_invoice_url || null,
      description: 'Stripe invoice',
    });
  } else if (type === 'invoice.payment_failed') {
    await db
      .prepare(`UPDATE companies SET subscription_status = 'past_due', updated_at = ? WHERE id = ?`)
      .run(nowIso(), company.id);
    await recordBillingEvent(db, company.id, 'invoice', {
      invoiceId: object.id || '',
      amountGbp: typeof object.amount_due === 'number' ? object.amount_due / 100 : null,
      currency: object.currency || 'gbp',
      status: 'payment_failed',
      hostedInvoiceUrl: object.hosted_invoice_url || null,
      description: 'Stripe invoice — payment failed',
    });
  } else {
    return { handled: false, companyId: company.id, type };
  }
  return { handled: true, companyId: company.id, type };
  });
  });
}
