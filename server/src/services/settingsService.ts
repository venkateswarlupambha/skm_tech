import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { DEFAULT_SETTINGS } from '../db/seed.js';

export async function getAllSettings(db: DB): Promise<Record<string, unknown>> {
  const rows = await db.prepare(`SELECT key, value_json FROM app_settings`).all() as {
    key: string;
    value_json: string;
  }[];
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

export async function getSetting<T = unknown>(db: DB, key: string, fallback?: T): Promise<T> {
  const row = await db.prepare(`SELECT value_json FROM app_settings WHERE key = ?`).get(key) as
    | { value_json: string }
    | undefined;
  if (!row) {
    return (fallback !== undefined ? fallback : DEFAULT_SETTINGS[key]) as T;
  }
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return row.value_json as unknown as T;
  }
}

export async function getCompanyTimezone(db: DB): Promise<string> {
  return String(await getSetting(db, 'timezone', 'Europe/London'));
}

export async function updateSettings(
  db: DB,
  updates: Record<string, unknown>,
  actorUserId: number
): Promise<Record<string, unknown>> {
  const ts = nowIso();
  const upsert = await db.prepare(
    `INSERT INTO app_settings (key, value_json, updated_by_user_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`
  );
  for (const [key, value] of Object.entries(updates)) {
    await upsert.run(key, JSON.stringify(value), actorUserId, ts);
  }
  return await getAllSettings(db);
}
