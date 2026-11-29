import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';

export interface NotificationInput {
  userId: number;
  category: string;
  title: string;
  message: string;
  linkUrl?: string;
}

export async function notifyUser(db: DB, input: NotificationInput): Promise<number> {
  const res = await db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, FALSE, ?)`
  ).run(input.userId, input.category, input.title, input.message, input.linkUrl ?? '', nowIso());
  return Number(res.lastInsertRowid);
}

export async function notifyUsers(db: DB, userIds: number[], input: Omit<NotificationInput, 'userId'>): Promise<void> {
  const uniqueIds = [...new Set(userIds.filter((id) => Number.isFinite(id) && id > 0))];
  const ts = nowIso();
  const stmt = await db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, FALSE, ?)`
  );
  for (const uid of uniqueIds) {
    await stmt.run(uid, input.category, input.title, input.message, input.linkUrl ?? '', ts);
  }
}

export async function notifyAdmins(db: DB, input: Omit<NotificationInput, 'userId'>): Promise<void> {
  const admins = await db.prepare(
    `SELECT u.id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.name = 'admin' AND u.status = 'active'`
  ).all() as { id: number }[];
  await notifyUsers(
    db,
    admins.map((a) => a.id),
    input
  );
}
