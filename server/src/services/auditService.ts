import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';

export interface AuditInput {
  companyId?: number | null;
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

const SENSITIVE_KEYS = new Set([
  'password', 'password_hash', 'newPassword', 'ni_number', 'niNumber',
  'share_code', 'shareCode', 'passport_number', 'passportNumber',
  'token', 'token_hash',
]);

/** Deep-copy a value for the audit log with secrets/UK identity numbers removed (GDPR data minimisation). */
export function redactForAudit(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactForAudit);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.has(k) ? '[redacted]' : redactForAudit(v);
    }
    return out;
  }
  return value;
}

export async function recordAudit(db: DB, input: AuditInput): Promise<void> {
  const actorName = input.actorName || (input.actorUserId ? await resolveActorName(db, input.actorUserId) : 'System');
  // Tenant scope: explicit companyId wins, else derive from the actor, else
  // the default company (system/unknown-identifier events).
  let companyId = input.companyId ?? null;
  if (companyId == null && input.actorUserId) {
    const row = await db.prepare(`SELECT company_id FROM users WHERE id = ?`).get(input.actorUserId) as { company_id: number } | undefined;
    companyId = row?.company_id ?? null;
  }
  if (companyId == null) {
    const row = await db.prepare(`SELECT id FROM companies ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined;
    companyId = row?.id ?? 0;
  }
  await db.prepare(
    `INSERT INTO audit_logs (
      company_id, actor_user_id, actor_name, action, entity_type, entity_id,
      details, previous_value_json, new_value_json, reason, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    companyId,
    input.actorUserId ?? null,
    actorName,
    input.action,
    input.entityType,
    input.entityId != null ? String(input.entityId) : '',
    input.details ?? '',
    input.previousValue !== undefined ? JSON.stringify(redactForAudit(input.previousValue)) : null,
    input.newValue !== undefined ? JSON.stringify(redactForAudit(input.newValue)) : null,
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
