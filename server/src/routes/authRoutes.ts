import { Router } from 'express';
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

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

export function createAuthRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(25, 15 * 60 * 1000);

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const { identifier, password } = loginSchema.parse(req.body);
      const ip = req.ip || '';
      const ua = req.get('user-agent') || '';
      const deviceInfo = parseDeviceInfo(ua);
      const now = nowIso();

      const maxFailed = Number(await getSetting(db, 'max_failed_logins', config.maxFailedLogins));
      const lockoutMins = Number(await getSetting(db, 'lockout_minutes', config.lockoutMinutes));
      const idleMinutes = Number(await getSetting(db, 'session_idle_minutes', config.sessionIdleMinutes));

      const user = await db
        .prepare(
          `SELECT u.*, r.name AS role_name, r.display_name AS role_display_name,
                  e.id AS employee_id, e.employee_code, e.full_name, e.department_id, e.employment_status
           FROM users u
           JOIN roles r ON r.id = u.role_id
           LEFT JOIN employees e ON e.user_id = u.id
           WHERE LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?)`
        )
        .get(identifier, identifier) as
        | {
            id: number;
            username: string;
            email: string;
            password_hash: string;
            role_id: number;
            status: string;
            failed_login_attempts: number;
            locked_until: string | null;
            must_change_password: number;
            role_name: string;
            role_display_name: string;
            employee_id: number | null;
            employee_code: string | null;
            full_name: string | null;
            department_id: number | null;
            employment_status: string | null;
          }
        | undefined;

      if (!user) {
        await db.prepare(
          `INSERT INTO login_events (
            identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, 'login_failed', 'password', ?, ?, ?, 'Invalid credentials', ?)`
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

      if (user.status !== 'active' || (user.employment_status && user.employment_status !== 'active')) {
        await db.prepare(
          `INSERT INTO login_events (
            user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, 'account_disabled', 'password', ?, ?, ?, ?, ?)`
        ).run(user.id, user.employee_id, identifier, ip, ua, deviceInfo, `Account status: ${user.status}`, now);

        await recordAudit(db, {
          actorUserId: user.id,
          action: 'LOGIN_BLOCKED_DISABLED',
          entityType: 'user',
          entityId: user.id,
          details: `Blocked login for disabled/inactive account (${user.status})`,
          ipAddress: ip,
        });
        res.status(403).json({ error: 'Your account is disabled or inactive. Contact your administrator.' });
        return;
      }

      if (user.locked_until && user.locked_until > now) {
        await db.prepare(
          `INSERT INTO login_events (
            user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, 'account_locked', 'password', ?, ?, ?, 'Account temporarily locked due to failed logins', ?)`
        ).run(user.id, user.employee_id, identifier, ip, ua, deviceInfo, now);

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
            user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, failure_reason, created_at
          ) VALUES (?, ?, ?, ?, 'password', ?, ?, ?, ?, ?)`
        ).run(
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

      // Reset failed counters & create session
      const rawToken = generateSessionToken();
      const tokenHash = hashToken(rawToken);
      const expiresAt = addHoursIso(now, config.sessionMaxHours);

      const sessionRes = await db
        .prepare(
          `INSERT INTO sessions (
            user_id, token_hash, ip_address, user_agent, device_info, created_at, expires_at, last_activity_at, termination_reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`
        )
        .run(user.id, tokenHash, ip, ua, deviceInfo, now, expiresAt, now);
      const sessionId = Number(sessionRes.lastInsertRowid);

      const loginEventRes = await db
        .prepare(
          `INSERT INTO login_events (
            user_id, employee_id, identifier_attempted, event_type, auth_method, ip_address, user_agent, device_info, session_id, login_at, created_at
          ) VALUES (?, ?, ?, 'login_success', 'password', ?, ?, ?, ?, ?, ?)`
        )
        .run(user.id, user.employee_id, identifier, ip, ua, deviceInfo, sessionId, now, now);
      const loginEventId = Number(loginEventRes.lastInsertRowid);

      await db.prepare(`UPDATE sessions SET login_event_id = ? WHERE id = ?`).run(loginEventId, sessionId);
      await db.prepare(
        `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?`
      ).run(now, now, user.id);

      await recordAudit(db, {
        actorUserId: user.id,
        action: 'LOGIN_SUCCESS',
        entityType: 'auth',
        entityId: user.id,
        details: `Successful login (${deviceInfo})`,
        ipAddress: ip,
      });

      if (user.role_name === 'employee') {
        await notifyAdmins(db, {
          category: 'login',
          title: 'Employee Signed In',
          message: `${user.full_name || user.username} (${user.employee_code || user.username}) signed in from ${deviceInfo}.`,
          linkUrl: '/admin/login-activity',
        });
      }

      const permRows = await db
        .prepare(
          `SELECT p.resource || ':' || p.action AS perm
           FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id
           WHERE rp.role_id = ?`
        )
        .all(user.role_id) as { perm: string }[];

      res.cookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.cookieSecure,
        maxAge: Math.max(idleMinutes, 60) * 60 * 1000,
        path: '/',
      });

      res.json({
        user: {
          userId: user.id,
          username: user.username,
          email: user.email,
          roleName: user.role_name,
          roleDisplayName: user.role_display_name,
          employeeId: user.employee_id,
          employeeCode: user.employee_code,
          fullName: user.full_name || user.username,
          departmentId: user.department_id,
          mustChangePassword: Boolean(user.must_change_password),
          permissions: permRows.map((p) => p.perm),
        },
      });
    } catch (err) {
      next(err);
    }
  });


  // Invite / set-password link validation (public, token in query)
  router.get('/invite/validate', async (req, res) => {
    const invite = await findValidInvite(db, String(req.query.token || ''));
    if (!invite || invite.userStatus !== 'active') {
      res.status(400).json({ error: 'This link is invalid, expired, or has already been used. Ask your administrator to send a new one.' });
      return;
    }
    const settings = await getAllSettings(db);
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
  router.post('/invite/accept', loginLimiter, async (req, res, next) => {
    try {
      const { token, newPassword } = z.object({
        token: z.string().min(20).max(200),
        newPassword: z.string().min(8, 'Password must be at least 8 characters').max(200),
      }).parse(req.body);
      const invite = await findValidInvite(db, token);
      if (!invite || invite.userStatus !== 'active') {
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
  router.post('/forgot-password', loginLimiter, async (req, res, next) => {
    try {
      const { identifier } = z.object({ identifier: z.string().trim().min(1).max(200) }).parse(req.body);
      const user = await db.prepare(
        `SELECT u.id, u.username, u.email, u.status, e.id AS employee_id, e.full_name
         FROM users u LEFT JOIN employees e ON e.user_id = u.id
         WHERE LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?)`
      ).get(identifier, identifier) as
        | { id: number; username: string; email: string; status: string; employee_id: number | null; full_name: string | null }
        | undefined;
      if (user && user.status === 'active' && user.email) {
        const { token } = await createAccountLink(db, {
          userId: user.id, employeeId: user.employee_id, purpose: 'password_reset', ttlHours: 1,
        });
        const settings = await getAllSettings(db);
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
            user_id, employee_id, identifier_attempted, event_type, auth_method,
            ip_address, user_agent, device_info, session_id, login_at, logout_at, duration_seconds, created_at
          ) VALUES (?, ?, ?, 'logout_manual', 'session', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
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
        .prepare(`SELECT must_change_password, last_login_at, last_logout_at FROM users WHERE id = ?`)
      .get(auth.userId) as {
      must_change_password: number;
      last_login_at: string | null;
      last_logout_at: string | null;
    };

    const unreadNotifications = (
      await db.prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = FALSE`)
        .get(auth.userId) as { cnt: number }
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
        permissions: Array.from(auth.permissions),
        unreadNotifications,
      },
    });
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

  return router;
}
