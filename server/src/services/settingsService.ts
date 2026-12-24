import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { DEFAULT_SETTINGS } from '../db/seed.js';
import { getDefaultCompany } from './companyService.js';

/**
 * Per-company settings (Phase 3). Every function takes an optional companyId;
 * when omitted (public/default contexts) the default (first) company is used,
 * so unauthenticated branding never leaks another tenant's settings.
 */
async function resolveCompanyId(db: DB, companyId?: number | null): Promise<number> {
  if (companyId != null) return companyId;
  const company = await getDefaultCompany(db);
  return company?.id ?? 0;
}

export async function getAllSettings(db: DB, companyId?: number | null): Promise<Record<string, unknown>> {
  const cid = await resolveCompanyId(db, companyId);
  const rows = (await db
    .prepare(`SELECT key, value_json FROM app_settings WHERE company_id = ?`)
    .all(cid)) as { key: string; value_json: string }[];
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      merged[row.key] = JSON.parse(row.value_json);
    } catch {
      merged[row.key] = row.value_json;
    }
  }
  return merged;
}

export async function getSetting<T = unknown>(
  db: DB,
  key: string,
  fallback?: T,
  companyId?: number | null
): Promise<T> {
  const cid = await resolveCompanyId(db, companyId);
  const row = (await db
    .prepare(`SELECT value_json FROM app_settings WHERE company_id = ? AND key = ?`)
    .get(cid, key)) as { value_json: string } | undefined;
  if (!row) {
    return (fallback !== undefined ? fallback : DEFAULT_SETTINGS[key]) as T;
  }
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return row.value_json as unknown as T;
  }
}

export async function getCompanyTimezone(db: DB, companyId?: number | null): Promise<string> {
  return String(await getSetting(db, 'timezone', 'Europe/London', companyId));
}

export async function updateSettings(
  db: DB,
  updates: Record<string, unknown>,
  actorUserId: number,
  companyId?: number | null
): Promise<Record<string, unknown>> {
  const cid = await resolveCompanyId(db, companyId);
  const ts = nowIso();
  const upsert = await db.prepare(
    `INSERT INTO app_settings (company_id, key, value_json, updated_by_user_id, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(company_id, key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`
  );
  for (const [key, value] of Object.entries(updates)) {
    await upsert.run(cid, key, JSON.stringify(value), actorUserId, ts);
  }
  // Keep the companies row (name/branding shown in auth/company APIs) in sync.
  if (typeof updates.company_name === 'string' && updates.company_name.trim()) {
    await db.prepare(`UPDATE companies SET name = ?, updated_at = ? WHERE id = ?`).run(updates.company_name.trim(), ts, cid);
  }
  if (typeof updates.brand_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(updates.brand_color)) {
    await db.prepare(`UPDATE companies SET brand_color = ?, updated_at = ? WHERE id = ?`).run(updates.brand_color, ts, cid);
  }
  if (typeof updates.company_logo_path === 'string') {
    await db.prepare(`UPDATE companies SET logo_path = ?, updated_at = ? WHERE id = ?`).run(updates.company_logo_path, ts, cid);
  }
  return await getAllSettings(db, cid);
}
