import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';

export interface NotificationInput {
  companyId?: number | null;
  userId: number;
  category: string;
  title: string;
  message: string;
  linkUrl?: string;
}

async function resolveCompanyId(db: DB, userId: number, companyId?: number | null): Promise<number> {
  if (companyId != null) return companyId;
  const row = await db.prepare(`SELECT company_id FROM users WHERE id = ?`).get(userId) as { company_id: number } | undefined;
  if (row) return row.company_id;
  const def = await db.prepare(`SELECT id FROM companies ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined;
  return def?.id ?? 0;
}

export async function notifyUser(db: DB, input: NotificationInput): Promise<number> {
  const companyId = await resolveCompanyId(db, input.userId, input.companyId);
  const res = await db.prepare(
    `INSERT INTO notifications (company_id, user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
  ).run(companyId, input.userId, input.category, input.title, input.message, input.linkUrl ?? '', nowIso());
  return Number(res.lastInsertRowid);
}

export async function notifyUsers(db: DB, userIds: number[], input: Omit<NotificationInput, 'userId'>): Promise<void> {
  const uniqueIds = [...new Set(userIds.filter((id) => Number.isFinite(id) && id > 0))];
  const ts = nowIso();
  const stmt = await db.prepare(
    `INSERT INTO notifications (company_id, user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
  );
  for (const uid of uniqueIds) {
    const companyId = await resolveCompanyId(db, uid, input.companyId);
    await stmt.run(companyId, uid, input.category, input.title, input.message, input.linkUrl ?? '', ts);
  }
}

/** Notify owners/admins of ONE company only (never across tenants). */
export async function notifyAdmins(db: DB, input: Omit<NotificationInput, 'userId'>, companyId?: number | null): Promise<void> {
  const cid = companyId ?? input.companyId ?? null;
  const admins = (cid != null
    ? await db.prepare(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.name IN ('admin', 'owner') AND u.status = 'active' AND u.company_id = ?`
      ).all(cid)
    : await db.prepare(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.name IN ('admin', 'owner') AND u.status = 'active'
           AND u.company_id = (SELECT id FROM companies ORDER BY id ASC LIMIT 1)`
      ).all()) as { id: number }[];
  await notifyUsers(
    db,
    admins.map((a) => a.id),
    input
  );
}
