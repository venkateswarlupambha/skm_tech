import crypto from 'node:crypto';
import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { hashToken } from '../utils/crypto.js';

export type InvitePurpose = 'invite' | 'password_reset';

/**
 * Secure, expiring, single-use account links (employee invite / set-password
 * and forgot-password). Only the SHA-256 hash of the token is stored; the raw
 * token exists only in the emailed link. Issuing a new link revokes any
 * previous unused links for the same user and purpose (resend semantics).
 */
export async function createAccountLink(
  db: DB,
  opts: { userId: number; employeeId?: number | null; purpose: InvitePurpose; createdByUserId?: number | null; ttlHours?: number }
): Promise<{ token: string; expiresAt: string }> {
  const now = nowIso();
  const ttlHours = opts.ttlHours ?? (opts.purpose === 'invite' ? 72 : 1);
  const expiresAt = new Date(Date.now() + ttlHours * 3600000).toISOString();
  await db.prepare(
    `UPDATE account_invites SET revoked_at = ?
     WHERE user_id = ? AND purpose = ? AND used_at IS NULL AND revoked_at IS NULL`
  ).run(now, opts.userId, opts.purpose);
  const token = crypto.randomBytes(32).toString('base64url');
  const owner = await db.prepare(`SELECT company_id FROM users WHERE id = ?`).get(opts.userId) as { company_id: number } | undefined;
  await db.prepare(
    `INSERT INTO account_invites (company_id, user_id, employee_id, purpose, token_hash, expires_at, created_by_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(owner?.company_id ?? 0, opts.userId, opts.employeeId ?? null, opts.purpose, hashToken(token), expiresAt, opts.createdByUserId ?? null, now);
  return { token, expiresAt };
}

export interface ValidInvite {
  companyId: number;
  companyStatus: string;
  id: number;
  userId: number;
  employeeId: number | null;
  purpose: InvitePurpose;
  expiresAt: string;
  username: string;
  email: string;
  fullName: string | null;
  userStatus: string;
}

export async function findValidInvite(db: DB, token: string): Promise<ValidInvite | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const row = await db.prepare(
    `SELECT ai.id, ai.company_id, ai.user_id, ai.employee_id, ai.purpose, ai.expires_at, ai.used_at, ai.revoked_at,
            u.username, u.email, u.status AS user_status, e.full_name, c.status AS company_status
     FROM account_invites ai
     JOIN users u ON u.id = ai.user_id
     JOIN companies c ON c.id = ai.company_id
     LEFT JOIN employees e ON e.user_id = u.id
     WHERE ai.token_hash = ?`
  ).get(hashToken(token)) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.used_at || row.revoked_at) return null;
  if (String(row.expires_at) <= nowIso()) return null;
  return {
    companyId: Number(row.company_id),
    companyStatus: String(row.company_status),
    id: Number(row.id),
    userId: Number(row.user_id),
    employeeId: row.employee_id != null ? Number(row.employee_id) : null,
    purpose: row.purpose as InvitePurpose,
    expiresAt: String(row.expires_at),
    username: String(row.username),
    email: String(row.email),
    fullName: (row.full_name as string) || null,
    userStatus: String(row.user_status),
  };
}

export async function revokeAccountLinks(db: DB, userId: number): Promise<number> {
  const result = await db.prepare(
    `UPDATE account_invites SET revoked_at = ?
     WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL`
  ).run(nowIso(), userId);
  return Number(result.changes || 0);
}
