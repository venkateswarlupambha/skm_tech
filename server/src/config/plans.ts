/**
 * Single source of truth for SaaS pricing (Phase 3 Stripe billing).
 * Prices are GBP per employee per month. Annual billing is charged once a
 * year at the annual rate x 12; monthly billing is +20%. Stripe Price
 * objects must be created to match these amounts (see README) and their IDs
 * supplied via STRIPE_PRICE_* env vars — amounts here drive the public
 * pricing endpoint, demo-mode invoices and seat caps.
 */
export type CompanyPlan = 'starter' | 'growth' | 'business';
export type BillingInterval = 'monthly' | 'annual';

export const TRIAL_DAYS = 14;
/** New signups trial Growth so they see hiring/approvals/import/branding. */
export const DEFAULT_TRIAL_PLAN: CompanyPlan = 'growth';

export interface PlanDefinition {
  id: CompanyPlan;
  name: string;
  /** GBP per employee per month, billed monthly. */
  monthlyPriceGbp: number;
  /** GBP per employee per month, billed annually. */
  annualPriceGbp: number;
  /** Seat cap; null = unlimited. */
  employeeLimit: number | null;
  features: string[];
}

export const PLANS: Record<CompanyPlan, PlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    monthlyPriceGbp: 4.79,
    annualPriceGbp: 3.99,
    employeeLimit: 25,
    features: ['Core HR records', 'Attendance', 'Leave', 'Documents', 'Payslips'],
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    monthlyPriceGbp: 8.39,
    annualPriceGbp: 6.99,
    employeeLimit: 100,
    features: [
      'Everything in Starter',
      'Hiring pipeline',
      'Approvals centre',
      'Reminders',
      'Historical CSV import',
      'Company branding',
    ],
  },
  business: {
    id: 'business',
    name: 'Business',
    monthlyPriceGbp: 13.19,
    annualPriceGbp: 10.99,
    employeeLimit: null,
    features: ['Everything in Growth', 'Unlimited employees', 'Priority support', 'Advanced reports & audit', 'Data export'],
  },
};

export const PLAN_LIST: PlanDefinition[] = [PLANS.starter, PLANS.growth, PLANS.business];

export function isCompanyPlan(value: unknown): value is CompanyPlan {
  return value === 'starter' || value === 'growth' || value === 'business';
}

export function planPriceGbp(plan: CompanyPlan, interval: BillingInterval): number {
  return interval === 'annual' ? PLANS[plan].annualPriceGbp : PLANS[plan].monthlyPriceGbp;
}

/** Total charged per billing period for `seats` employees. */
export function periodTotalGbp(plan: CompanyPlan, interval: BillingInterval, seats: number): number {
  const perMonth = planPriceGbp(plan, interval) * Math.max(1, seats);
  return Math.round(perMonth * (interval === 'annual' ? 12 : 1) * 100) / 100;
}

export function publicPlans() {
  return PLAN_LIST.map((p) => ({ ...p }));
}
