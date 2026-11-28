import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';

export interface NotificationInput {
  userId: number;
  category: string;
  title: string;
  message: string;
  linkUrl?: string;
}

export function notifyUser(db: DB, input: NotificationInput): number {
  const res = db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(input.userId, input.category, input.title, input.message, input.linkUrl ?? '', nowIso());
  return Number(res.lastInsertRowid);
}

export function notifyUsers(db: DB, userIds: number[], input: Omit<NotificationInput, 'userId'>): void {
  const uniqueIds = [...new Set(userIds.filter((id) => Number.isFinite(id) && id > 0))];
  const ts = nowIso();
  const stmt = db.prepare(
    `INSERT INTO notifications (user_id, category, title, message, link_url, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  );
  for (const uid of uniqueIds) {
    stmt.run(uid, input.category, input.title, input.message, input.linkUrl ?? '', ts);
  }
}

export function notifyAdmins(db: DB, input: Omit<NotificationInput, 'userId'>): void {
  const admins = db.prepare(
    `SELECT u.id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.name IN ('super_admin', 'admin') AND u.status = 'active'`
  ).all() as { id: number }[];
  notifyUsers(
    db,
    admins.map((a) => a.id),
    input
  );
}
