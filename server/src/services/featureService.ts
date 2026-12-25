import { NextFunction, Request, Response } from 'express';
import { DB } from '../db/database.js';
import { getSetting } from './settingsService.js';

/**
 * Per-company feature toggles (Phase 11 Settings Centre).
 * Stored as one `feature_toggles` JSON object in app_settings; anything
 * missing defaults to ON so existing companies are unaffected. Turning a
 * feature off hides it from navigation and makes its API return
 * 403 { code: 'feature_disabled' } — data is always preserved.
 * Core areas (dashboard, people, My space, billing, settings, security)
 * are intentionally not toggleable.
 */
export const FEATURE_KEYS = [
  'hiring',
  'attendance',
  'rota',
  'timesheets',
  'leave',
  'tasks',
  'documents',
  'payslips',
  'support',
  'announcements',
  'reports',
  'guided_tour',
  'help_centre',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type FeatureToggles = Record<FeatureKey, boolean>;

export function normaliseFeatureToggles(raw: unknown): FeatureToggles {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = {} as FeatureToggles;
  for (const key of FEATURE_KEYS) out[key] = obj[key] !== false;
  return out;
}

export async function getFeatureToggles(db: DB, companyId: number): Promise<FeatureToggles> {
  return normaliseFeatureToggles(await getSetting(db, 'feature_toggles', {}, companyId));
}

export async function isFeatureEnabled(db: DB, companyId: number, key: FeatureKey): Promise<boolean> {
  return (await getFeatureToggles(db, companyId))[key];
}

/**
 * Express guard mounted in app.ts in front of each module's router.
 * Unauthenticated requests fall through so the module's own requireAuth
 * produces the usual 401; authenticated requests for a disabled module
 * get a clear 403 the client can explain.
 */
export function requireFeature(db: DB, key: FeatureKey) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next();
      return;
    }
    void isFeatureEnabled(db, req.auth.companyId, key)
      .then((enabled) => {
        if (enabled) {
          next();
          return;
        }
        res.status(403).json({
          error: 'This feature has been turned off by your company admin.',
          code: 'feature_disabled',
          feature: key,
        });
      })
      .catch(next);
  };
}
