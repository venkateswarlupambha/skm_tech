import { Router, type Request, type Response } from 'express';
import { withTransaction } from '../db/database.js';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { addHoursIso, addMinutesIso, diffSeconds, nowIso } from '../config/timezone.js';
import {
  generateSessionToken,
  hashPassword,
  hashToken,
  parseDeviceInfo,
  verifyPassword,
} from '../utils/crypto.js';
import {
  createRateLimiter,
  requireAuth,
  SESSION_COOKIE_NAME,
} from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins } from '../services/notificationService.js';
import { getAllSettings, getSetting } from '../services/settingsService.js';
import { createAccountLink, findValidInvite } from '../services/inviteService.js';
import { sendEmail } from '../services/mailService.js';
import { seedCompanyDefaults } from '../db/seed.js';
import { rlsBypassMiddleware } from '../db/tenantContext.js';
import { PLANS, companyToApi, createCompany, type CompanyPlan } from '../services/companyService.js';
import { DEFAULT_TRIAL_PLAN, TRIAL_DAYS } from '../config/plans.js';
import {
  decryptSecret, encryptSecret, formatSetupKey, generateBackupCodes,
  generateTotpSecret, hashBackupCode, looksLikeBackupCode, otpauthUri, verifyTotp,
} from '../services/twoFactorService.js';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

const signupSchema = z.object({
  companyName: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150),
  email: z.string().trim().email('Valid email is required').max(200),
  password: z.string().min(10, 'Password must be at least 10 characters').max(200)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Brand colour must be a hex colour like #2563eb').optional(),
  employeeCount: z.number().int().min(1).max(100000).optional(),
});

function companySummary(row: { company_id: number; company_name: string; company_slug: string; company_plan: string; company_status: string }) {
  return {
    id: row.company_id,
    name: row.company_name,
    slug: row.company_slug,
    plan: row.company_plan,
    status: row.company_status,
  };
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});


interface LoginUserRow {
  id: number; username: string; email: string; password_hash: string;
  role_id: number; status: string; failed_login_attempts: number;
  locked_until: string | null; must_change_password: number;
  role_name: string; role_display_name: string;
  employee_id: number | null; employee_code: string | null;
  full_name: string | null; department_id: number | null;
  employment_status: string | null; company_id: number;
  company_name: string; company_slug: string; company_plan: string;
  company_status: string; two_factor_enabled: boolean;
}

async function fetchLoginUser(db: DB, identifier: string): Promise<LoginUserRow | undefined> {
  return await db.prepare(
    `SELECT u.*, r.name AS role_name, r.display_name AS role_display_name,
            e.id AS employee_id, e.employee_code, e.full_name, e.department_id, e.employment_status,
            c.name AS company_name, c.slug AS company_slug, c.plan AS company_plan, c.status AS company_status
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN companies c ON c.id = u.company_id
     LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = u.company_id
     WHERE LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?)`
  ).get(identifier, identifier) as LoginUserRow | undefined;
}

/** Company policy: owners/admins must set up 2FA (enforced via banner +
 *  cannot disable while the policy is on). */
async function twoFactorSetupRequired(db: DB, user: { company_id: number; role_name: string; two_factor_enabled: boolean }): Promise<boolean> {
  if (user.two_factor_enabled) return false;
  if (user.role_name !== 'owner' && user.role_name !== 'admin') return false;
  return Boolean(await getSetting(db, 'require_two_factor_admins', false, user.company_id));
}

/**
 * Verify a second factor for a user: TOTP code (±1 window, replay-proof via
 * last-used step) or a single-use backup code (consumed on success).
 * Returns which method matched, or null. Never logs the code.
 */
async function verifySecondFactor(
  db: DB, config: AppConfig, userId: number, code: string
): Promise<'totp' | 'backup' | null> {
  const row = await db.prepare(
    `SELECT two_factor_secret, two_factor_enabled, two_factor_last_step FROM users WHERE id = ?`
  ).get(userId) as { two_factor_secret: string | null; two_factor_enabled: boolean; two_factor_last_step: number | string | null } | undefined;
  if (!row?.two_factor_enabled || !row.two_factor_secret) return null;
  const secret = decryptSecret(row.two_factor_secret, config.appSecret);
  if (secret && /^\d{6}$/.test(code.replace(/\s/g, ''))) {
    const step = verifyTotp(secret, code);
    const lastStep = row.two_factor_last_step == null ? null : Number(row.two_factor_last_step);
    if (step !== null && (lastStep === null || step > lastStep)) {
      await db.prepare(`UPDATE users SET two_factor_last_step = ? WHERE id = ?`).run(step, userId);
      return 'totp';
    }
    return null;
  }
  if (looksLikeBackupCode(code)) {
    const res = await db.prepare(
      `UPDATE two_factor_backup_codes SET used_at = ?
       WHERE id = (SELECT id FROM two_factor_backup_codes
                   WHERE user_id = ? AND code_hash = ? AND used_at IS NULL LIMIT 1)`
    ).run(nowIso(), userId, hashBackupCode(code));
    if (res.changes > 0) return 'backup';
  }
  return null;
}

async function replaceBackupCodes(db: DB, companyId: number, userId: number): Promise<string[]> {
  const codes = generateBackupCodes();
  const now = nowIso();
  await db.prepare(`DELETE FROM two_factor_backup_codes WHERE user_id = ?`).run(userId);
  for (const code of codes) {
    await db.prepare(
      `INSERT INTO two_factor_backup_codes (company_id, user_id, code_hash, created_at) VALUES (?, ?, ?, ?)`
    ).run(companyId, userId, hashBackupCode(code), now);
  }
  return codes;
}

export function createAuthRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(25, 15 * 60 * 1000);


  /** Create the session + login event + response after ALL factors pass. */
  async function finishLogin(
    req: Request,
    res: Response,
    user: LoginUserRow,
    identifier: string,
    authMethod: string
  ): Promise<void> {
    const ip = req.ip || '';
    const ua = req.get('user-agent') || '';
    const deviceInfo = parseDeviceInfo(ua);
    const now = nowIso();
    const idleMinutes = Number(await getSetting(db, 'session_idle_minutes', config.sessionIdleMinutes, user.company_id));
    const rawToken = generateSessionToken();
    const sessionRes = await db.prepare(
      `INSERT INTO sessions (company_id, user_id, token_hash, ip_address, user_agent, device_info, created_at, expires_at, last_activity_at, termination_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
    ).run(user.company_id, user.id, hashToken(rawToken), ip, ua, deviceInfo, now, addHoursIso(now, config.sessionMaxHours), now);
    const sessionId = Number(sessionRes.lastInsertRowid);
    const loginEventRes = await db.prepare(
      `INSERT INTO login_events (company_id, user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, session_id, login_at, created_at)
       VALUES (?, ?, ?, ?, 'login_success', ?, ?, ?, ?, ?, ?, ?)`
    ).run(user.company_id, user.id, user.employee_id, identifier, authMethod, ip, ua, deviceInfo, sessionId, now, now);
    await db.prepare(`UPDATE sessions SET login_event_id = ? WHERE id = ?`).run(Number(loginEventRes.lastInsertRowid), sessionId);
    await db.prepare(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?`
    ).run(now, now, user.id);
    await recordAudit(db, {
      actorUserId: user.id, action: 'LOGIN_SUCCESS', entityType: 'auth', entityId: user.id,
      details: `Successful login (${deviceInfo}${authMethod !== 'password' ? `, ${authMethod}` : ''})`, ipAddress: ip,
    });
    if (user.role_name === 'employee') {
      await notifyAdmins(db, {
        category: 'login', title: 'Employee Signed In',
        message: `${user.full_name || user.username} (${user.employee_code || user.username}) signed in from ${deviceInfo}.`,
        linkUrl: '/admin/login-activity',
      }, user.company_id);
    }
    const permRows = await db.prepare(
      `SELECT p.resource || ':' || p.action AS perm FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`
    ).all(user.role_id) as { perm: string }[];
    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true, sameSite: 'lax', secure: config.cookieSecure,
      maxAge: Math.max(idleMinutes, 60) * 60 * 1000, path: '/',
    });
    res.json({
      user: {
        userId: user.id, username: user.username, email: user.email,
        roleName: user.role_name, roleDisplayName: user.role_display_name,
        employeeId: user.employee_id, employeeCode: user.employee_code,
        fullName: user.full_name || user.username, departmentId: user.department_id,
        mustChangePassword: Boolean(user.must_change_password),
        twoFactorEnabled: Boolean(user.two_factor_enabled),
        twoFactorSetupRequired: await twoFactorSetupRequired(db, user),
        permissions: permRows.map((r) => r.perm),
        companyId: user.company_id, company: companySummary(user),
      },
      company: companySummary(user),
    });
  }

  router.post('/login', loginLimiter, rlsBypassMiddleware('login credential lookup'), async (req, res, next) => {
    try {
      const { identifier, password } = loginSchema.parse(req.body);
      const ip = req.ip || '';
      const ua = req.get('user-agent') || '';
      const deviceInfo = parseDeviceInfo(ua);
      const now = nowIso();

      const user = await fetchLoginUser(db, identifier);

      const settingsCompanyId = user?.company_id;
      const maxFailed = Number(await getSetting(db, 'max_failed_logins', config.maxFailedLogins, settingsCompanyId));
      const lockoutMins = Number(await getSetting(db, 'lockout_minutes', config.lockoutMinutes, settingsCompanyId));
      const idleMinutes = Number(await getSetting(db, 'session_idle_minutes', config.sessionIdleMinutes, settingsCompanyId));

      if (!user) {
        await db.prepare(
          `INSERT INTO login_events (
            company_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES ((SELECT id FROM companies ORDER BY id ASC LIMIT 1), ?, 'login_failed', 'password', ?, ?, ?, 'Invalid credentials', ?)`
        ).run(identifier, ip, ua, deviceInfo, now);

        await recordAudit(db, {
          actorName: identifier,
          action: 'LOGIN_FAILED',
          entityType: 'auth',
          details: `Failed login attempt for unknown identifier "${identifier}"`,
          ipAddress: ip,
        });
        res.status(401).json({ error: 'Invalid username/email or password' });
        return;
      }

      if (user.company_status !== 'active' || user.status !== 'active' || (user.employment_status && user.employment_status !== 'active')) {
        await db.prepare(
          `INSERT INTO login_events (
            company_id, user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, ?, 'account_disabled', 'password', ?, ?, ?, ?, ?)`
        ).run(user.company_id, user.id, user.employee_id, identifier, ip, ua, deviceInfo, `Account status: ${user.status}`, now);

        await recordAudit(db, {
          actorUserId: user.id,
          action: 'LOGIN_BLOCKED_DISABLED',
          entityType: 'user',
          entityId: user.id,
          details: `Blocked login for disabled/inactive account (${user.status})`,
          ipAddress: ip,
        });
        res.status(403).json({
          error: user.company_status !== 'active'
            ? 'This company account has been deactivated. Contact your company owner.'
            : 'Your account is disabled or inactive. Contact your administrator.',
        });
        return;
      }

      if (user.locked_until && user.locked_until > now) {
        await db.prepare(
          `INSERT INTO login_events (
            company_id, user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, ?, 'account_locked', 'password', ?, ?, ?, 'Account temporarily locked due to failed logins', ?)`
        ).run(user.company_id, user.id, user.employee_id, identifier, ip, ua, deviceInfo, now);

        res.status(423).json({
          error: 'Account is temporarily locked due to repeated failed login attempts. Please try again later or contact Admin.',
        });
        return;
      }

      const valid = verifyPassword(password, user.password_hash);
      if (!valid) {
        const nextFailed = user.failed_login_attempts + 1;
        const shouldLock = nextFailed >= maxFailed;
        const lockedUntil = shouldLock ? addMinutesIso(now, lockoutMins) : null;

        await db.prepare(
          `UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`
        ).run(nextFailed, lockedUntil, now, user.id);

        await db.prepare(
          `INSERT INTO login_events (
            company_id, user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, ?, ?, 'password', ?, ?, ?, ?, ?)`
        ).run(
          user.company_id,
          user.id,
          user.employee_id,
          identifier,
          shouldLock ? 'account_locked' : 'login_failed',
          ip,
          ua,
          deviceInfo,
          shouldLock ? `Locked for ${lockoutMins} minutes after ${nextFailed} failed attempts` : 'Invalid password',
          now
        );

        await recordAudit(db, {
          actorUserId: user.id,
          action: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
          entityType: 'user',
          entityId: user.id,
          details: shouldLock
            ? `Account locked for ${lockoutMins}m after ${nextFailed} failed attempts`
            : `Failed password attempt (${nextFailed}/${maxFailed})`,
          ipAddress: ip,
        });

        res.status(shouldLock ? 423 : 401).json({
          error: shouldLock
            ? `Account locked for ${lockoutMins} minutes after repeated failed attempts.`
            : 'Invalid username/email or password',
        });
        return;
      }

      // Password OK. If 2FA is on, no session yet: issue a short-lived
      // challenge and require the authenticator / backup code next.
      if (user.two_factor_enabled) {
        const challengeToken = generateSessionToken();
        await db.prepare(`DELETE FROM two_factor_challenges WHERE user_id = ?`).run(user.id);
        await db.prepare(
          `INSERT INTO two_factor_challenges (company_id, user_id, token_hash, attempts, expires_at, created_at)
           VALUES (?, ?, ?, 0, ?, ?)`
        ).run(user.company_id, user.id, hashToken(challengeToken), addMinutesIso(now, 5), now);
        await recordAudit(db, {
          actorUserId: user.id, action: 'LOGIN_2FA_CHALLENGE', entityType: 'auth', entityId: user.id,
          details: 'Password accepted; two-factor code requested', ipAddress: ip,
        });
        res.json({ twoFactorRequired: true, challengeToken, expiresInSeconds: 300 });
        return;
      }

      await finishLogin(req, res, user, identifier, 'password');
    } catch (err) {
      next(err);
    }
  });




  // Second step of sign-in: authenticator code or single-use backup code.
  // The challenge token was issued only after the password passed; it
  // expires in 5 minutes and allows at most 5 code attempts.
  const twoFactorLimiter = createRateLimiter(25, 15 * 60 * 1000);
  router.post('/login/2fa', twoFactorLimiter, rlsBypassMiddleware('2FA login challenge'), async (req, res, next) => {
    try {
      const { challengeToken, code } = z.object({
        challengeToken: z.string().min(20).max(200),
        code: z.string().trim().min(6).max(20),
      }).parse(req.body);
      const ip = req.ip || '';
      const now = nowIso();
      const challenge = await db.prepare(
        `SELECT * FROM two_factor_challenges WHERE token_hash = ?`
      ).get(hashToken(challengeToken)) as
        | { id: number; company_id: number; user_id: number; attempts: number; expires_at: string }
        | undefined;
      if (!challenge || challenge.expires_at <= now || challenge.attempts >= 5) {
        if (challenge) await db.prepare(`DELETE FROM two_factor_challenges WHERE id = ?`).run(challenge.id);
        res.status(401).json({ error: 'This sign-in attempt has expired. Please sign in again.' });
        return;
      }
      const userRow = await db.prepare(`SELECT username FROM users WHERE id = ?`).get(challenge.user_id) as { username: string } | undefined;
      const user = userRow ? await fetchLoginUser(db, userRow.username) : undefined;
      if (!user || user.company_status !== 'active' || user.status !== 'active' || !user.two_factor_enabled) {
        await db.prepare(`DELETE FROM two_factor_challenges WHERE id = ?`).run(challenge.id);
        res.status(401).json({ error: 'This sign-in attempt has expired. Please sign in again.' });
        return;
      }
      const method = await verifySecondFactor(db, config, user.id, code);
      if (!method) {
        const attempts = challenge.attempts + 1;
        if (attempts >= 5) {
          await db.prepare(`DELETE FROM two_factor_challenges WHERE id = ?`).run(challenge.id);
        } else {
          await db.prepare(`UPDATE two_factor_challenges SET attempts = ? WHERE id = ?`).run(attempts, challenge.id);
        }
        await db.prepare(
          `INSERT INTO login_events (company_id, user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at)
           VALUES (?, ?, ?, ?, 'login_failed', 'two_factor', ?, ?, ?, 'Invalid two-factor code', ?)`
        ).run(user.company_id, user.id, user.employee_id, user.username, ip, req.get('user-agent') || '', parseDeviceInfo(req.get('user-agent') || ''), now);
        await recordAudit(db, {
          actorUserId: user.id, action: 'LOGIN_2FA_FAILED', entityType: 'auth', entityId: user.id,
          details: `Invalid two-factor code at sign-in (attempt ${attempts}/5)`, ipAddress: ip,
        });
        res.status(401).json({
          error: attempts >= 5
            ? 'Too many incorrect codes. Please sign in again.'
            : 'That code is not correct. Check your authenticator app and try again.',
        });
        return;
      }
      await db.prepare(`DELETE FROM two_factor_challenges WHERE id = ?`).run(challenge.id);
      await recordAudit(db, {
        actorUserId: user.id, action: 'LOGIN_2FA_SUCCESS', entityType: 'auth', entityId: user.id,
        details: method === 'backup' ? 'Two-factor passed with a backup code' : 'Two-factor passed with authenticator code',
        ipAddress: ip,
      });
      await finishLogin(req, res, user, user.username, method === 'backup' ? 'password+backup_code' : 'password+totp');
    } catch (err) { next(err); }
  });

  // Owner self-signup: creates a new company (UK defaults seeded), its owner
  // account + employee record, and signs the owner in. One account belongs to
  // one company (email globally unique); duplicate company names are allowed
  // (the slug is uniquified). Signup starts a 14-day free trial (no card)
  // on Growth so owners see hiring/approvals/import/branding; companies
  // declaring >100 employees trial Business instead. Seat cap = trial plan.
  router.post('/signup', loginLimiter, rlsBypassMiddleware('owner signup creates new company'), async (req, res, next) => {
    try {
      const data = signupSchema.parse(req.body);
      const email = data.email.toLowerCase();
      const existing = await db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
        return;
      }
      const plan: CompanyPlan =
        data.employeeCount && data.employeeCount > (PLANS.growth.employeeLimit ?? 100)
          ? 'business'
          : DEFAULT_TRIAL_PLAN;
      const trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString();
      const ip = req.ip || '';
      const ua = req.get('user-agent') || '';
      const deviceInfo = parseDeviceInfo(ua);
      const now = nowIso();
      const rawToken = generateSessionToken();

      const result = await withTransaction(db, async (tx) => {
        const company = await createCompany(tx, {
          name: data.companyName,
          plan,
          employeeLimit: PLANS[plan].employeeLimit,
          brandColor: data.brandColor,
          subscriptionStatus: 'trialing',
          trialEndsAt,
        });
        await seedCompanyDefaults(tx, company.id, {
          companyName: data.companyName,
          brandColor: data.brandColor,
          companyEmail: email,
        });
        const ownerRole = await tx.prepare(`SELECT id FROM roles WHERE name = 'owner'`).get() as { id: number } | undefined;
        if (!ownerRole) throw new Error('Owner role is missing');
        let username = email.split('@')[0].replace(/[^a-z0-9._-]/gi, '').toLowerCase() || 'owner';
        if (username.length < 3) username = `${username}owner`;
        if (await tx.prepare(`SELECT id FROM users WHERE LOWER(username) = LOWER(?)`).get(username)) {
          username = `${username}${company.id}`;
        }
        const userRes = await tx.prepare(
          `INSERT INTO users (company_id, username, email, password_hash, role_id, status, must_change_password, last_login_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', FALSE, ?, ?, ?)`
        ).run(company.id, username, email, hashPassword(data.password), ownerRole.id, now, now, now);
        const userId = Number(userRes.lastInsertRowid);
        const adminDept = await tx.prepare(
          `SELECT id FROM departments WHERE company_id = ? AND code = 'ADMIN'`
        ).get(company.id) as { id: number } | undefined;
        const empRes = await tx.prepare(
          `INSERT INTO employees (company_id, user_id, employee_code, full_name, email, department_id, job_title,
             employment_type, employment_status, start_date, onboarding_status, verification_status, created_at, updated_at)
           VALUES (?, ?, 'EMP-0001', ?, ?, ?, 'Company Owner', 'full_time', 'active', ?, 'pending', 'not_submitted', ?, ?)`
        ).run(company.id, userId, data.fullName, email, adminDept?.id ?? null, now.slice(0, 10), now, now);
        const employeeId = Number(empRes.lastInsertRowid);
        const templates = await tx.prepare(
          `SELECT * FROM onboarding_checklist_templates WHERE company_id = ? AND is_active = TRUE ORDER BY sort_order ASC, id ASC`
        ).all(company.id) as Array<{ id: number; title: string; description: string; is_required: boolean; sort_order: number }>;
        for (const tpl of templates) {
          await tx.prepare(
            `INSERT INTO employee_onboarding_items (company_id, employee_id, template_id, title, description, is_required, is_completed, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
          ).run(company.id, employeeId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
        }
        await tx.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, actor_user_id, created_at)
           VALUES (?, ?, 'hired', ?, ?, ?, ?)`
        ).run(company.id, employeeId, now.slice(0, 10), `Company owner account created via signup (${data.companyName})`, userId, now);
        const sessionRes = await tx.prepare(
          `INSERT INTO sessions (company_id, user_id, token_hash, ip_address, user_agent, device_info, created_at, expires_at, last_activity_at, termination_reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
        ).run(company.id, userId, hashToken(rawToken), ip, ua, deviceInfo, now, addHoursIso(now, config.sessionMaxHours), now);
        const sessionId = Number(sessionRes.lastInsertRowid);
        const loginEventRes = await tx.prepare(
          `INSERT INTO login_events (company_id, user_id, employee_id, identifier_attempted, event_type, auth_method,
             ip_address, user_agent, device_info, session_id, login_at, created_at)
           VALUES (?, ?, ?, ?, 'login_success', 'password', ?, ?, ?, ?, ?, ?)`
        ).run(company.id, userId, employeeId, email, ip, ua, deviceInfo, sessionId, now, now);
        await tx.prepare(`UPDATE sessions SET login_event_id = ? WHERE id = ?`).run(Number(loginEventRes.lastInsertRowid), sessionId);
        await recordAudit(tx, {
          companyId: company.id, actorUserId: userId, action: 'COMPANY_SIGNUP', entityType: 'company',
          entityId: company.id, details: `New company "${data.companyName}" created via owner signup (plan: ${plan})`,
          ipAddress: ip,
        });
        const permRows = await tx.prepare(
          `SELECT p.resource || ':' || p.action AS perm FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`
        ).all(ownerRole.id) as { perm: string }[];
        return { company, userId, username, employeeId, departmentId: adminDept?.id ?? null, permissions: permRows.map((r) => r.perm) };
      });

      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.cookieSecure,
        maxAge: Math.max(config.sessionIdleMinutes, 60) * 60 * 1000,
        path: '/',
      });
      const company = companyToApi(result.company, 1);
      res.status(201).json({
        user: {
          userId: result.userId,
          username: result.username,
          email,
          roleName: 'owner',
          roleDisplayName: 'Owner',
          employeeId: result.employeeId,
          employeeCode: 'EMP-0001',
          fullName: data.fullName,
          departmentId: result.departmentId,
          mustChangePassword: false,
          permissions: result.permissions,
          companyId: result.company.id,
          company: { id: company.id, name: company.name, slug: company.slug, plan: company.plan, status: company.status },
        },
        company,
      });
    } catch (err) {
      next(err);
    }
  });

  // Invite / set-password link validation (public, token in query)
  router.get('/invite/validate', rlsBypassMiddleware('invite token validation'), async (req, res) => {
    const invite = await findValidInvite(db, String(req.query.token || ''));
    if (!invite || invite.userStatus !== 'active' || invite.companyStatus !== 'active') {
      res.status(400).json({ error: 'This link is invalid, expired, or has already been used. Ask your administrator to send a new one.' });
      return;
    }
    const settings = await getAllSettings(db, invite.companyId);
    res.json({
      valid: true,
      purpose: invite.purpose,
      username: invite.username,
      fullName: invite.fullName,
      companyName: settings.company_name,
      expiresAt: invite.expiresAt,
    });
  });

  // Accept invite / reset password: set own password via single-use link
  router.post('/invite/accept', loginLimiter, rlsBypassMiddleware('invite accept / set password'), async (req, res, next) => {
    try {
      const { token, newPassword } = z.object({
        token: z.string().min(20).max(200),
        newPassword: z.string().min(8, 'Password must be at least 8 characters').max(200),
      }).parse(req.body);
      const invite = await findValidInvite(db, token);
      if (!invite || invite.userStatus !== 'active' || invite.companyStatus !== 'active') {
        res.status(400).json({ error: 'This link is invalid, expired, or has already been used. Ask your administrator to send a new one.' });
        return;
      }
      const now = nowIso();
      await db.prepare(
        `UPDATE users SET password_hash = ?, must_change_password = FALSE, failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`
      ).run(hashPassword(newPassword), now, invite.userId);
      await db.prepare(`UPDATE account_invites SET used_at = ? WHERE id = ?`).run(now, invite.id);
      await db.prepare(
        `UPDATE account_invites SET revoked_at = ? WHERE user_id = ? AND id != ? AND used_at IS NULL AND revoked_at IS NULL`
      ).run(now, invite.userId, invite.id);
      await db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'password_reset' WHERE user_id = ? AND termination_reason = 'active'`
      ).run(now, invite.userId);
      await recordAudit(db, {
        actorUserId: invite.userId,
        action: invite.purpose === 'invite' ? 'INVITE_ACCEPTED' : 'PASSWORD_RESET_VIA_LINK',
        entityType: 'user',
        entityId: invite.userId,
        details: invite.purpose === 'invite' ? 'Employee set password via invite link' : 'Password reset via emailed link',
        ipAddress: req.ip || '',
      });
      res.json({ ok: true, username: invite.username });
    } catch (err) { next(err); }
  });

  // Forgot password: always responds generically (no account enumeration).
  // The reset link is only ever emailed, never returned in the response.
  router.post('/forgot-password', loginLimiter, rlsBypassMiddleware('password reset lookup'), async (req, res, next) => {
    try {
      const { identifier } = z.object({ identifier: z.string().trim().min(1).max(200) }).parse(req.body);
      const user = await db.prepare(
        `SELECT u.id, u.company_id, u.username, u.email, u.status, e.id AS employee_id, e.full_name, c.status AS company_status
         FROM users u JOIN companies c ON c.id = u.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = u.company_id
         WHERE LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?)`
      ).get(identifier, identifier) as
        | { id: number; company_id: number; username: string; email: string; status: string; employee_id: number | null; full_name: string | null; company_status: string }
        | undefined;
      if (user && user.status === 'active' && user.company_status === 'active' && user.email) {
        const { token } = await createAccountLink(db, {
          userId: user.id, employeeId: user.employee_id, purpose: 'password_reset', ttlHours: 1,
        });
        const settings = await getAllSettings(db, user.company_id);
        const companyName = String(settings.company_name || 'Your company');
        const link = `${(config.appPublicUrl || config.appOrigin || '').replace(/\/$/, '')}/set-password?token=${encodeURIComponent(token)}`;
        await sendEmail(config, {
          to: user.email,
          subject: `Reset your ${companyName} portal password`,
          text: [
            `Hello ${user.full_name || user.username},`,
            '',
            `We received a request to reset your ${companyName} employee portal password.`,
            '',
            `Set a new password here (link expires in 1 hour and can be used once):`,
            link,
            '',
            'If you did not request this, you can ignore this email — your password will not change.',
          ].join('\n'),
        });
        await recordAudit(db, {
          actorUserId: user.id,
          action: 'PASSWORD_RESET_LINK_REQUESTED',
          entityType: 'user',
          entityId: user.id,
          details: 'Password reset link emailed (forgot-password)',
          ipAddress: req.ip || '',
        });
      }
      res.json({ ok: true, message: 'If an account exists for those details, a password reset link has been emailed.' });
    } catch (err) { next(err); }
  });

  router.post('/logout', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const now = nowIso();
      const session = await db
        .prepare(`SELECT id, created_at, login_event_id, ip_address, user_agent, device_info FROM sessions WHERE id = ?`)
        .get(auth.sessionId) as
        | {
            id: number;
            created_at: string;
            login_event_id: number | null;
            ip_address: string;
            user_agent: string;
            device_info: string;
          }
        | undefined;

      if (session) {
        const duration = diffSeconds(session.created_at, now);
        await db.prepare(
          `UPDATE sessions SET terminated_at = ?, termination_reason = 'manual_logout' WHERE id = ?`
        ).run(now, session.id);

        if (session.login_event_id) {
          await db.prepare(
            `UPDATE login_events SET logout_at = ?, duration_seconds = ? WHERE id = ?`
          ).run(now, duration, session.login_event_id);
        }

        await db.prepare(
          `INSERT INTO login_events (
            company_id, user_id, employee_id, identifier_attempted, event_type, auth_method,
            ip_address, user_agent, device_info, session_id, login_at, logout_at, duration_seconds, created_at
          ) VALUES (?, ?, ?, ?, 'logout_manual', 'session', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          auth.companyId,
          auth.userId,
          auth.employeeId,
          auth.username,
          req.ip || session.ip_address,
          req.get('user-agent') || session.user_agent,
          session.device_info,
          session.id,
          session.created_at,
          now,
          duration,
          now
        );

        await db.prepare(`UPDATE users SET last_logout_at = ?, updated_at = ? WHERE id = ?`).run(
          now,
          now,
          auth.userId
        );

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'LOGOUT_MANUAL',
          entityType: 'auth',
          entityId: auth.userId,
          details: `Manual logout after ${duration}s`,
          ipAddress: req.ip || '',
        });
      }

      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const userRow = await db
        .prepare(`SELECT must_change_password, last_login_at, last_logout_at, tour_completed_at, two_factor_enabled, theme_preference, notify_email, notify_in_app FROM users WHERE id = ?`)
      .get(auth.userId) as {
      must_change_password: number;
      last_login_at: string | null;
      last_logout_at: string | null;
      tour_completed_at: string | null;
      two_factor_enabled: boolean;
      theme_preference: string | null;
      notify_email: boolean;
      notify_in_app: boolean;
    };

    const unreadNotifications = (
      await db.prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE company_id = ? AND user_id = ? AND is_read = FALSE`)
        .get(auth.companyId, auth.userId) as { cnt: number }
    ).cnt;

    res.json({
      user: {
        userId: auth.userId,
        username: auth.username,
        email: auth.email,
        roleName: auth.roleName,
        roleDisplayName: auth.roleDisplayName,
        employeeId: auth.employeeId,
        employeeCode: auth.employeeCode,
        fullName: auth.fullName,
        departmentId: auth.departmentId,
        mustChangePassword: Boolean(userRow?.must_change_password),
        lastLoginAt: userRow?.last_login_at ?? null,
        lastLogoutAt: userRow?.last_logout_at ?? null,
        tourCompletedAt: userRow?.tour_completed_at ?? null,
        twoFactorEnabled: Boolean(userRow?.two_factor_enabled),
        themePreference: ['light', 'dark', 'system'].includes(userRow?.theme_preference || '') ? userRow.theme_preference : 'system',
        notifyEmail: userRow?.notify_email !== false,
        notifyInApp: userRow?.notify_in_app !== false,
        twoFactorSetupRequired: await twoFactorSetupRequired(db, {
          company_id: auth.companyId, role_name: auth.roleName,
          two_factor_enabled: Boolean(userRow?.two_factor_enabled),
        }),
        permissions: Array.from(auth.permissions),
        unreadNotifications,
        companyId: auth.companyId,
        company: {
          id: auth.companyId,
          name: auth.companyName,
          slug: auth.companySlug,
          plan: auth.companyPlan,
          status: auth.companyStatus,
        },
      },
      company: {
        id: auth.companyId,
        name: auth.companyName,
        slug: auth.companySlug,
        plan: auth.companyPlan,
        status: auth.companyStatus,
      },
    });
  });

  // Personal preferences: theme (light/dark/system) + notification channels.
  router.patch('/preferences', requireAuth, async (req, res, next) => {
    try {
      const data = z.object({
        themePreference: z.enum(['light', 'dark', 'system']).optional(),
        notifyEmail: z.boolean().optional(),
        notifyInApp: z.boolean().optional(),
      }).parse(req.body ?? {});
      const auth = req.auth!;
      const row = await db.prepare(`SELECT theme_preference, notify_email, notify_in_app FROM users WHERE id = ?`).get(auth.userId) as {
        theme_preference: string | null; notify_email: boolean; notify_in_app: boolean;
      };
      const theme = data.themePreference ?? row?.theme_preference ?? 'system';
      const notifyEmail = data.notifyEmail ?? row?.notify_email !== false;
      const notifyInApp = data.notifyInApp ?? row?.notify_in_app !== false;
      await db.prepare(`UPDATE users SET theme_preference = ?, notify_email = ?, notify_in_app = ?, updated_at = ? WHERE id = ?`)
        .run(theme, notifyEmail, notifyInApp, nowIso(), auth.userId);
      res.json({ ok: true, themePreference: theme, notifyEmail, notifyInApp });
    } catch (err) {
      next(err);
    }
  });

  // Guided tour: stored per user so it shows once on first login.
  // Replaying from Help simply posts here again on finish/skip.
  router.post('/tour-complete', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const now = nowIso();
      await db.prepare(`UPDATE users SET tour_completed_at = ?, updated_at = ? WHERE id = ?`).run(now, now, auth.userId);
      res.json({ ok: true, tourCompletedAt: now });
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
      const user = await db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(auth.userId) as {
        password_hash: string;
      };
      if (!verifyPassword(currentPassword, user.password_hash)) {
        res.status(400).json({ error: 'Current password is incorrect' });
        return;
      }
      const now = nowIso();
      const newHash = hashPassword(newPassword);
      await db.prepare(
        `UPDATE users SET password_hash = ?, must_change_password = FALSE, updated_at = ? WHERE id = ?`
      ).run(newHash, now, auth.userId);

      // Terminate other sessions except current
      await db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'password_reset'
         WHERE user_id = ? AND id != ? AND termination_reason = 'active'`
      ).run(now, auth.userId, auth.sessionId);

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'PASSWORD_CHANGED',
        entityType: 'user',
        entityId: auth.userId,
        details: 'User changed own password',
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Two-factor authentication (TOTP) management, own account only ---
  router.get('/2fa/status', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const row = await db.prepare(
      `SELECT two_factor_enabled, two_factor_enabled_at FROM users WHERE id = ?`
    ).get(auth.userId) as { two_factor_enabled: boolean; two_factor_enabled_at: string | null };
    const remaining = await db.prepare(
      `SELECT COUNT(*) AS cnt FROM two_factor_backup_codes WHERE user_id = ? AND used_at IS NULL`
    ).get(auth.userId) as { cnt: number };
    res.json({
      enabled: Boolean(row?.two_factor_enabled),
      enabledAt: row?.two_factor_enabled_at ?? null,
      backupCodesRemaining: Number(remaining.cnt),
      requiredByCompany: await twoFactorSetupRequired(db, {
        company_id: auth.companyId, role_name: auth.roleName,
        two_factor_enabled: Boolean(row?.two_factor_enabled),
      }),
    });
  });

  // Step 1: verify password, generate a pending secret. 2FA is NOT active
  // until the user proves the authenticator works via /2fa/enable.
  router.post('/2fa/setup', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
      const user = await db.prepare(
        `SELECT password_hash, two_factor_enabled, email FROM users WHERE id = ?`
      ).get(auth.userId) as { password_hash: string; two_factor_enabled: boolean; email: string };
      if (!verifyPassword(password, user.password_hash)) {
        res.status(400).json({ error: 'Password is incorrect' });
        return;
      }
      if (user.two_factor_enabled) {
        res.status(400).json({ error: 'Two-factor authentication is already on. Turn it off first to set up a new authenticator.' });
        return;
      }
      const secret = generateTotpSecret();
      await db.prepare(`UPDATE users SET two_factor_pending_secret = ?, updated_at = ? WHERE id = ?`)
        .run(encryptSecret(secret, config.appSecret), nowIso(), auth.userId);
      res.json({
        secret,
        setupKey: formatSetupKey(secret),
        otpauthUri: otpauthUri(secret, user.email || auth.username),
      });
    } catch (err) { next(err); }
  });

  // Step 2: confirm with a code from the authenticator, then activate and
  // issue the 8 single-use backup codes (shown once, stored hashed).
  router.post('/2fa/enable', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { code } = z.object({ code: z.string().trim().min(6).max(20) }).parse(req.body);
      const user = await db.prepare(
        `SELECT two_factor_pending_secret, two_factor_enabled FROM users WHERE id = ?`
      ).get(auth.userId) as { two_factor_pending_secret: string | null; two_factor_enabled: boolean };
      if (user.two_factor_enabled) {
        res.status(400).json({ error: 'Two-factor authentication is already on.' });
        return;
      }
      const secret = user.two_factor_pending_secret
        ? decryptSecret(user.two_factor_pending_secret, config.appSecret) : null;
      const step = secret ? verifyTotp(secret, code) : null;
      if (!secret || step === null) {
        await recordAudit(db, {
          actorUserId: auth.userId, action: 'TWO_FACTOR_ENABLE_FAILED', entityType: 'user', entityId: auth.userId,
          details: 'Incorrect code while confirming two-factor setup', ipAddress: req.ip || '',
        });
        res.status(400).json({ error: 'That code is not correct. Start setup again and enter the newest code from your authenticator app.' });
        return;
      }
      const now = nowIso();
      await db.prepare(
        `UPDATE users SET two_factor_secret = two_factor_pending_secret, two_factor_pending_secret = NULL,
           two_factor_enabled = TRUE, two_factor_enabled_at = ?, two_factor_last_step = ?, updated_at = ?
         WHERE id = ?`
      ).run(now, step, now, auth.userId);
      const backupCodes = await replaceBackupCodes(db, auth.companyId, auth.userId);
      await recordAudit(db, {
        actorUserId: auth.userId, action: 'TWO_FACTOR_ENABLED', entityType: 'user', entityId: auth.userId,
        details: 'Two-factor authentication enabled (authenticator app)', ipAddress: req.ip || '',
      });
      res.json({ ok: true, backupCodes });
    } catch (err) { next(err); }
  });

  router.post('/2fa/disable', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { password, code } = z.object({
        password: z.string().min(1).max(200), code: z.string().trim().min(6).max(20),
      }).parse(req.body);
      const user = await db.prepare(
        `SELECT password_hash, two_factor_enabled FROM users WHERE id = ?`
      ).get(auth.userId) as { password_hash: string; two_factor_enabled: boolean };
      if (!user.two_factor_enabled) {
        res.status(400).json({ error: 'Two-factor authentication is not on.' });
        return;
      }
      const required = Boolean(await getSetting(db, 'require_two_factor_admins', false, auth.companyId));
      if (required && (auth.roleName === 'owner' || auth.roleName === 'admin')) {
        res.status(403).json({ error: 'Your company requires two-factor authentication for owners and admins, so it cannot be turned off. Ask the company owner to change this in Settings.' });
        return;
      }
      if (!verifyPassword(password, user.password_hash)) {
        res.status(400).json({ error: 'Password is incorrect' });
        return;
      }
      const method = await verifySecondFactor(db, config, auth.userId, code);
      if (!method) {
        await recordAudit(db, {
          actorUserId: auth.userId, action: 'TWO_FACTOR_DISABLE_FAILED', entityType: 'user', entityId: auth.userId,
          details: 'Incorrect code while trying to disable two-factor authentication', ipAddress: req.ip || '',
        });
        res.status(400).json({ error: 'That code is not correct.' });
        return;
      }
      const now = nowIso();
      await db.prepare(
        `UPDATE users SET two_factor_secret = NULL, two_factor_pending_secret = NULL,
           two_factor_enabled = FALSE, two_factor_enabled_at = NULL, two_factor_last_step = NULL, updated_at = ?
         WHERE id = ?`
      ).run(now, auth.userId);
      await db.prepare(`DELETE FROM two_factor_backup_codes WHERE user_id = ?`).run(auth.userId);
      await db.prepare(`DELETE FROM two_factor_challenges WHERE user_id = ?`).run(auth.userId);
      await recordAudit(db, {
        actorUserId: auth.userId, action: 'TWO_FACTOR_DISABLED', entityType: 'user', entityId: auth.userId,
        details: 'Two-factor authentication disabled', ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  router.post('/2fa/backup-codes', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { password, code } = z.object({
        password: z.string().min(1).max(200), code: z.string().trim().min(6).max(20),
      }).parse(req.body);
      const user = await db.prepare(
        `SELECT password_hash, two_factor_enabled FROM users WHERE id = ?`
      ).get(auth.userId) as { password_hash: string; two_factor_enabled: boolean };
      if (!user.two_factor_enabled) {
        res.status(400).json({ error: 'Turn on two-factor authentication first.' });
        return;
      }
      if (!verifyPassword(password, user.password_hash)) {
        res.status(400).json({ error: 'Password is incorrect' });
        return;
      }
      const method = await verifySecondFactor(db, config, auth.userId, code);
      if (!method) {
        res.status(400).json({ error: 'That code is not correct.' });
        return;
      }
      const backupCodes = await replaceBackupCodes(db, auth.companyId, auth.userId);
      await recordAudit(db, {
        actorUserId: auth.userId, action: 'TWO_FACTOR_BACKUP_CODES_REGENERATED', entityType: 'user', entityId: auth.userId,
        details: 'New backup codes generated (old codes no longer work)', ipAddress: req.ip || '',
      });
      res.json({ ok: true, backupCodes });
    } catch (err) { next(err); }
  });

  return router;
}
