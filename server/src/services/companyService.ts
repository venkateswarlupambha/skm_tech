import type { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { PLANS, type CompanyPlan } from '../config/plans.js';

export { PLANS, isCompanyPlan, type CompanyPlan, type BillingInterval } from '../config/plans.js';

/**
 * Multi-tenancy (Phase 3): every tenant-owned row carries company_id and all
 * queries are scoped by the authenticated user's company. A user account
 * belongs to exactly one company (users.email stays globally unique, so login
 * needs no company selector). Pricing/seat caps live in config/plans.ts;
 * Stripe billing state lives on the companies row (see billingService).
 */


export interface CompanyRow {
  id: number;
  name: string;
  slug: string;
  status: string;
  plan: string;
  employee_limit: number | null;
  brand_color: string;
  logo_path: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  subscription_status: string;
  billing_interval: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
  seats: number;
  created_at: string;
  updated_at: string;
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'company';
}

/** Find a free slug, appending -2, -3, ... on collision. */
export async function uniqueSlug(db: DB, base: string): Promise<string> {
  let candidate = base;
  for (let n = 2; ; n++) {
    const existing = await db.prepare(`SELECT id FROM companies WHERE slug = ?`).get(candidate);
    if (!existing) return candidate;
    candidate = `${base}-${n}`;
  }
}

export async function getCompanyById(db: DB, companyId: number): Promise<CompanyRow | undefined> {
  return (await db.prepare(`SELECT * FROM companies WHERE id = ?`).get(companyId)) as CompanyRow | undefined;
}

/** The pre-Phase-3 deployment's company (lowest id); used for public/default scoping. */
export async function getDefaultCompany(db: DB): Promise<CompanyRow | undefined> {
  return (await db.prepare(`SELECT * FROM companies ORDER BY id ASC LIMIT 1`).get()) as CompanyRow | undefined;
}

export async function countEmployees(db: DB, companyId: number): Promise<number> {
  const row = (await db
    .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE company_id = ? AND employment_status != 'archived'`)
    .get(companyId)) as { cnt: number };
  return Number(row.cnt);
}

export interface CapacityCheck {
  ok: boolean;
  current: number;
  limit: number | null;
  plan: string;
  subscriptionStatus: string;
  /** Why adding is blocked, when ok is false for billing reasons. */
  reason?: string;
}

export function trialExpired(company: Pick<CompanyRow, 'subscription_status' | 'trial_ends_at'>): boolean {
  return (
    company.subscription_status === 'trialing' &&
    Boolean(company.trial_ends_at) &&
    new Date(company.trial_ends_at!).getTime() < Date.now()
  );
}

/**
 * Seat-cap + subscription check before adding `adding` employees.
 * - NULL employee_limit = unlimited (migrated legacy company).
 * - past_due: grace period — existing staff keep working, adding is allowed
 *   up to the plan cap (billing UI warns).
 * - canceled / incomplete / expired trial: adding employees is blocked
 *   (read-only-ish); logins and existing data are untouched.
 */
/** Set once at app start: in free mode there are no seat caps or trial limits. */
let freeModeActive = false;
export function setFreeMode(on: boolean): void {
  freeModeActive = on;
}

export async function checkEmployeeCapacity(db: DB, companyId: number, adding = 1): Promise<CapacityCheck> {
  const company = await getCompanyById(db, companyId);
  const current = await countEmployees(db, companyId);
  if (freeModeActive) {
    return { current, limit: null, plan: company?.plan ?? 'starter', subscriptionStatus: 'free', ok: true };
  }
  const limit = company?.employee_limit ?? null;
  const subscriptionStatus = company?.subscription_status ?? 'none';
  const base = { current, limit, plan: company?.plan ?? 'starter', subscriptionStatus };
  if (company && trialExpired(company)) {
    return { ...base, ok: false, reason: 'Your free trial has ended. Choose a plan in Company billing to add employees.' };
  }
  if (subscriptionStatus === 'canceled') {
    return { ...base, ok: false, reason: 'Your subscription is canceled. Reactivate billing in Company settings to add employees.' };
  }
  if (subscriptionStatus === 'incomplete') {
    return { ...base, ok: false, reason: 'Your subscription payment is incomplete. Finish checkout in Company billing to add employees.' };
  }
  return { ...base, ok: limit === null || current + adding <= limit };
}

export function planLimitError(check: CapacityCheck): string {
  if (check.reason) return check.reason;
  return `Employee limit reached for the ${check.plan} plan (${check.current}/${check.limit}). Upgrade the plan in Company billing to add more employees.`;
}

export function companyToApi(company: CompanyRow, employeeCount?: number) {
  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    status: company.status,
    plan: company.plan,
    employeeLimit: company.employee_limit,
    ...(employeeCount !== undefined ? { employeeCount } : {}),
    brandColor: company.brand_color,
    hasLogo: Boolean(company.logo_path),
    subscriptionStatus: company.subscription_status,
    billingInterval: company.billing_interval,
    trialEndsAt: company.trial_ends_at,
    currentPeriodEnd: company.current_period_end,
    seats: company.seats,
    createdAt: company.created_at,
    updatedAt: company.updated_at,
  };
}

export async function createCompany(
  db: DB,
  input: {
    name: string;
    plan: CompanyPlan;
    employeeLimit: number | null;
    brandColor?: string;
    subscriptionStatus?: string;
    trialEndsAt?: string | null;
  }
): Promise<CompanyRow> {
  const ts = nowIso();
  const slug = await uniqueSlug(db, slugify(input.name));
  const res = await db
    .prepare(
      `INSERT INTO companies (name, slug, status, plan, employee_limit, brand_color, logo_path,
                              subscription_status, trial_ends_at, seats, created_at, updated_at)
       VALUES (?, ?, 'active', ?, ?, ?, '', ?, ?, 1, ?, ?)`
    )
    .run(input.name, slug, input.plan, input.employeeLimit, input.brandColor || '#2563eb',
      input.subscriptionStatus || 'none', input.trialEndsAt ?? null, ts, ts);
  return (await getCompanyById(db, Number(res.lastInsertRowid)))!;
}
