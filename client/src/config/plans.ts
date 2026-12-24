/**
 * Launch pricing — single place to change on the client.
 * Keep in sync with the server plan constants (server/src/config/plans.ts);
 * the billing screen prefers the plans returned by GET /api/company/billing
 * and the landing page prefers GET /api/billing/plans, falling back to these.
 *
 * Per employee, per month, GBP. Annual billing is the headline price;
 * monthly billing is +20%. 14-day free trial, no card required.
 */
export interface PlanInfo {
  id: 'starter' | 'growth' | 'business';
  name: string;
  annualPriceGbp: number;
  monthlyPriceGbp: number;
  employeeLimit: number | null; // null = unlimited
  blurb: string;
  features: string[];
}

export const TRIAL_DAYS = 14;

export const PLANS: PlanInfo[] = [
  {
    id: 'starter',
    name: 'Starter',
    annualPriceGbp: 3.99,
    monthlyPriceGbp: 4.79,
    employeeLimit: 25,
    blurb: 'Core HR for small teams',
    features: [
      'Up to 25 employees',
      'Employee records & self-service',
      'Attendance & timesheets',
      'Leave with UK bank holidays',
      'Documents by year & payslips',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    annualPriceGbp: 6.99,
    monthlyPriceGbp: 8.39,
    employeeLimit: 100,
    blurb: 'For companies that are hiring',
    features: [
      'Up to 100 employees',
      'Everything in Starter',
      'Hiring pipeline & offer letters',
      'Approvals inbox & reminders',
      'Historical data import',
      'Your logo & brand colour',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    annualPriceGbp: 10.99,
    monthlyPriceGbp: 13.19,
    employeeLimit: null,
    blurb: 'For larger teams, no limits',
    features: [
      'Unlimited employees',
      'Everything in Growth',
      'Advanced reports & audit log',
      'Company data export',
      'Priority support',
    ],
  },
];

export function planById(id: string | undefined | null): PlanInfo {
  return PLANS.find((p) => p.id === (id || '').toLowerCase()) || PLANS[0];
}

export function formatPriceGbp(amount: number): string {
  return `£${amount.toFixed(2)}`;
}
