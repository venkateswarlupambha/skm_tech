import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request tenant context for Postgres Row-Level Security.
 *
 * The DB layer (database.ts) reads this context on EVERY query and applies it
 * inside a short transaction with set_config(..., true) (SET LOCAL), so it is
 * safe with connection pooling: the setting can never leak to the next
 * request that reuses the connection.
 *
 * - runWithTenant(companyId, fn): normal authenticated work. RLS policies
 *   only allow rows whose company_id matches.
 * - runWithRlsBypass(reason, fn): ALLOWLISTED cross-tenant paths only
 *   (session resolution, login, signup, invite accept, password reset,
 *   public branding, Stripe webhook company resolution, migrations, seed).
 *   Every call site must pass a reason; grep for runWithRlsBypass to audit.
 * - No context at all: fail closed — tenant tables return/affect 0 rows.
 */
export interface TenantContext {
  companyId: number | null;
  bypass: boolean;
  bypassReason?: string;
}

const storage = new AsyncLocalStorage<TenantContext>();

export function getTenantContext(): TenantContext | undefined {
  return storage.getStore();
}

export function runWithTenant<T>(companyId: number, fn: () => Promise<T>): Promise<T>;
export function runWithTenant<T>(companyId: number, fn: () => T): T;
export function runWithTenant<T>(companyId: number, fn: () => Promise<T> | T): Promise<T> | T {
  if (!Number.isInteger(companyId) || companyId <= 0) {
    throw new Error(`Invalid tenant companyId: ${companyId}`);
  }
  return storage.run({ companyId, bypass: false }, fn);
}

export function runWithRlsBypass<T>(reason: string, fn: () => Promise<T>): Promise<T>;
export function runWithRlsBypass<T>(reason: string, fn: () => T): T;
export function runWithRlsBypass<T>(reason: string, fn: () => Promise<T> | T): Promise<T> | T {
  if (!reason.trim()) throw new Error('runWithRlsBypass requires a reason (audit allowlist)');
  return storage.run({ companyId: null, bypass: true, bypassReason: reason }, fn);
}

/** Express middleware: allowlisted public/bootstrap route. */
export function rlsBypassMiddleware(reason: string) {
  return (_req: unknown, _res: unknown, next: () => void): void => {
    runWithRlsBypass(reason, () => next());
  };
}
