/**
 * Settings Centre feature toggles (Phase 11). Mirrors
 * server/src/services/featureService.ts — keep keys in sync.
 * Missing keys default ON; core areas are never toggleable.
 */
export const FEATURE_DEFS = [
  { key: 'hiring', label: 'Hiring & onboarding', group: 'People', description: 'Job openings, candidate pipeline, interviews and offer letters.' },
  { key: 'attendance', label: 'Attendance', group: 'Time & work', description: 'Clock in/out, attendance records and corrections.' },
  { key: 'rota', label: 'Calendar & rota', group: 'Time & work', description: 'Shift patterns, rota planning and shift swaps.' },
  { key: 'timesheets', label: 'Timesheets', group: 'Time & work', description: 'Weekly timesheet submission and approval.' },
  { key: 'leave', label: 'Leave & holidays', group: 'Time & work', description: 'Leave requests, balances and approvals.' },
  { key: 'tasks', label: 'Tasks', group: 'Time & work', description: 'Task assignment and tracking for teams.' },
  { key: 'documents', label: 'Documents', group: 'Documents & pay', description: 'Employee document folders by year, verification and acceptance.' },
  { key: 'payslips', label: 'Payslips', group: 'Documents & pay', description: 'Upload payslips for employees to view and download.' },
  { key: 'support', label: 'Support', group: 'Communication', description: 'Employee messages to company admin and owner contact with Teamware support.' },
  { key: 'announcements', label: 'Announcements', group: 'Communication', description: 'Company-wide announcements on dashboards.' },
  { key: 'reports', label: 'Reports', group: 'Company', description: 'Headcount, attendance, leave and compliance reports.' },
  { key: 'guided_tour', label: 'Guided tour', group: 'Company', description: 'First-login walkthrough and “Take the tour” replay.' },
  { key: 'help_centre', label: 'Help Centre', group: 'Company', description: 'In-app guides for signed-in users. Public help stays available.' },
] as const;

export type FeatureKey = (typeof FEATURE_DEFS)[number]['key'];
export type FeatureToggles = Record<FeatureKey, boolean>;

export const ALL_FEATURES_ON: FeatureToggles = Object.fromEntries(
  FEATURE_DEFS.map((f) => [f.key, true])
) as FeatureToggles;

export function normaliseFeatures(raw: unknown): FeatureToggles {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...ALL_FEATURES_ON };
  for (const f of FEATURE_DEFS) out[f.key] = obj[f.key] !== false;
  return out;
}
