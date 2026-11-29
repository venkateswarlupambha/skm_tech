import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';

export interface AuditInput {
  actorUserId?: number | null;
  actorName?: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  ipAddress?: string;
}

export async function recordAudit(db: DB, input: AuditInput): Promise<void> {
  const actorName = input.actorName || (input.actorUserId ? await resolveActorName(db, input.actorUserId) : 'System');
  await db.prepare(
    `INSERT INTO audit_logs (
      actor_user_id, actor_name, action, entity_type, entity_id,
      details, previous_value_json, new_value_json, reason, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.actorUserId ?? null,
    actorName,
    input.action,
    input.entityType,
    input.entityId != null ? String(input.entityId) : '',
    input.details ?? '',
    input.previousValue !== undefined ? JSON.stringify(input.previousValue) : null,
    input.newValue !== undefined ? JSON.stringify(input.newValue) : null,
    input.reason ?? '',
    input.ipAddress ?? '',
    nowIso()
  );
}

async function resolveActorName(db: DB, userId: number): Promise<string> {
  const row = await db.prepare(
    `SELECT COALESCE(e.full_name, u.username) AS name
     FROM users u
     LEFT JOIN employees e ON e.user_id = u.id
     WHERE u.id = ?`
  ).get(userId) as { name: string } | undefined;
  return row?.name ?? `User #${userId}`;
}
