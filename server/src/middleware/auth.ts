import { Request, Response, NextFunction } from 'express';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { addMinutesIso, diffSeconds, nowIso } from '../config/timezone.js';
import { hashToken } from '../utils/crypto.js';
import { runWithRlsBypass, runWithTenant } from '../db/tenantContext.js';

export const SESSION_COOKIE_NAME = 'skm_session';

export interface AuthUser {
  userId: number;
  username: string;
  email: string;
  roleId: number;
  roleName: 'owner' | 'admin' | 'manager' | 'employee' | string;
  companyId: number;
  companyName: string;
  companySlug: string;
  companyPlan: string;
  companyStatus: string;
  roleDisplayName: string;
  employeeId: number | null;
  employeeCode: string | null;
  fullName: string;
  departmentId: number | null;
  permissions: Set<string>;
  sessionId: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

/** Owner is admin-level plus company/billing management. */
export function isAdminRole(roleName: string): boolean {
  return roleName === 'admin' || roleName === 'owner';
}

export function isOwnerRole(roleName: string): boolean {
  return roleName === 'owner';
}

export function hasPermission(user: AuthUser, resource: string, action: string): boolean {
  if (isAdminRole(user.roleName)) return true;
  return user.permissions.has(`${resource}:${action}`) || user.permissions.has(`${resource}:manage`);
}

export function authenticateSession(db: DB, config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Session resolution is allowlisted cross-tenant (company not known yet).
    // Once resolved, the rest of the request runs under that company's RLS
    // context; unauthenticated requests get no context (fail closed) and
    // public/bootstrap routes opt into bypass explicitly.
    void runWithRlsBypass('session resolution (authenticateSession)', async () => {
      await resolveSession(db, config, req, res, () => {
        if (req.auth) {
          runWithTenant(req.auth.companyId, () => next());
        } else {
          next();
        }
      });
    }).catch(next);
  };
}

async function resolveSession(
  db: DB,
  config: AppConfig,
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      next();
      return;
    }

    const tokenHash = hashToken(rawToken);
    const session = await db
        .prepare(
        `SELECT s.*, u.username, u.email, u.status AS user_status, u.role_id, u.company_id,
                r.name AS role_name, r.display_name AS role_display_name,
                e.id AS employee_id, e.employee_code, e.full_name, e.department_id,
                e.employment_status,
                c.name AS company_name, c.slug AS company_slug, c.plan AS company_plan,
                c.status AS company_status
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN roles r ON r.id = u.role_id
         JOIN companies c ON c.id = u.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = u.company_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          id: number;
          user_id: number;
          login_event_id: number | null;
          created_at: string;
          expires_at: string;
          last_activity_at: string;
          terminated_at: string | null;
          termination_reason: string;
          ip_address: string;
          user_agent: string;
          device_info: string;
          username: string;
          email: string;
          user_status: string;
          role_id: number;
          role_name: string;
          role_display_name: string;
          employee_id: number | null;
          employee_code: string | null;
          full_name: string | null;
          department_id: number | null;
          employment_status: string | null;
          company_id: number;
          company_name: string;
          company_slug: string;
          company_plan: string;
          company_status: string;
        }
      | undefined;

    if (!session || session.terminated_at || session.termination_reason !== 'active') {
      res.clearCookie(SESSION_COOKIE_NAME);
      next();
      return;
    }

    const now = nowIso();
    const idleCutoff = addMinutesIso(session.last_activity_at, config.sessionIdleMinutes);
    const isExpired = now > session.expires_at || now > idleCutoff;

    if (isExpired) {
      await db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'session_expired' WHERE id = ?`
      ).run(now, session.id);

      const duration = diffSeconds(session.created_at, now);
      if (session.login_event_id) {
        await db.prepare(
          `UPDATE login_events SET logout_at = ?, duration_seconds = ? WHERE id = ?`
        ).run(now, duration, session.login_event_id);
      }
      await db.prepare(
        `INSERT INTO login_events (
          company_id, user_id, employee_id, identifier_attempted, event_type, auth_method,
          ip_address, user_agent, device_info, session_id, login_at, logout_at, duration_seconds, created_at
        ) VALUES (?, ?, ?, ?, 'session_expired', 'session', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        session.company_id,
        session.user_id,
        session.employee_id,
        session.username,
        session.ip_address,
        session.user_agent,
        session.device_info,
        session.id,
        session.created_at,
        now,
        duration,
        now
      );

      res.clearCookie(SESSION_COOKIE_NAME);
      next();
      return;
    }

    if (
      session.company_status !== 'active' ||
      session.user_status !== 'active' ||
      (session.employment_status && session.employment_status !== 'active')
    ) {
      await db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'admin_terminated' WHERE id = ?`
      ).run(now, session.id);
      res.clearCookie(SESSION_COOKIE_NAME);
      next();
      return;
    }

    // Update last activity timestamp
    await db.prepare(`UPDATE sessions SET last_activity_at = ? WHERE id = ?`).run(now, session.id);

    const permRows = await db
        .prepare(
        `SELECT p.resource, p.action
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = ?`
      )
      .all(session.role_id) as { resource: string; action: string }[];

    const permissions = new Set<string>(permRows.map((p) => `${p.resource}:${p.action}`));

    req.auth = {
      companyId: session.company_id,
      companyName: session.company_name,
      companySlug: session.company_slug,
      companyPlan: session.company_plan,
      companyStatus: session.company_status,
      userId: session.user_id,
      username: session.username,
      email: session.email,
      roleId: session.role_id,
      roleName: session.role_name,
      roleDisplayName: session.role_display_name,
      employeeId: session.employee_id,
      employeeCode: session.employee_code,
      fullName: session.full_name || session.username,
      departmentId: session.department_id,
      permissions,
      sessionId: session.id,
    };

    next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isAdminRole(req.auth.roleName) && req.auth.roleName !== 'manager') {
    res.status(403).json({ error: 'Administrator access required' });
    return;
  }
  next();
}

export function requireStrictAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isAdminRole(req.auth.roleName)) {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isAdminRole(req.auth.roleName)) {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  next();
}

/** Owner-only (company deactivation, billing ownership actions). */
export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isOwnerRole(req.auth.roleName)) {
    res.status(403).json({ error: 'Company owner access required' });
    return;
  }
  next();
}

export function requirePermission(resource: string, action: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.auth, resource, action)) {
      res.status(403).json({ error: `Permission denied: ${resource}:${action}` });
      return;
    }
    next();
  };
}

/**
 * Returns employee IDs accessible by a Manager (direct reports or same department),
 * always within the caller's company. Admins/owners return null meaning
 * "unrestricted within their company" — callers MUST still filter by
 * company_id = auth.companyId.
 */
export async function getManagedEmployeeScope(db: DB, auth: AuthUser): Promise<number[] | null> {
  if (isAdminRole(auth.roleName)) {
    return null;
  }
  if (auth.roleName === 'manager') {
    const rows = await db
        .prepare(
        `SELECT id FROM employees
         WHERE company_id = ?
           AND (manager_employee_id = ?
            OR (department_id IS NOT NULL AND department_id = ?)
            OR id = ?)`
      )
      .all(auth.companyId, auth.employeeId ?? -1, auth.departmentId ?? -1, auth.employeeId ?? -1) as { id: number }[];
    return rows.map((r) => r.id);
  }
  return auth.employeeId ? [auth.employeeId] : [];
}

export async function canAccessEmployee(db: DB, auth: AuthUser, targetEmployeeId: number): Promise<boolean> {
  if (!Number.isInteger(targetEmployeeId) || targetEmployeeId <= 0) return false;
  // Tenant isolation first: nobody can access another company's employee.
  const target = await db.prepare(`SELECT company_id FROM employees WHERE id = ?`).get(targetEmployeeId) as
    | { company_id: number }
    | undefined;
  if (!target || target.company_id !== auth.companyId) return false;
  if (isAdminRole(auth.roleName)) return true;
  if (auth.employeeId === targetEmployeeId) return true;
  if (auth.roleName === 'manager') {
    const scope = await getManagedEmployeeScope(db, auth);
    return scope ? scope.includes(targetEmployeeId) : false;
  }
  return false;
}

/**
 * Simple sliding-window rate limiter for login and sensitive endpoints.
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

/**
 * CSRF protection via Origin/Referer validation for state-changing cookie requests.
 */
export function csrfOriginCheck(allowedOrigin: string) {
  const allowed = new Set([allowedOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174']);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get('host')}`;
      const devLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
      if (!allowed.has(origin) && origin !== hostOrigin && !devLocal) {
        res.status(403).json({ error: 'Cross-site request blocked' });
        return;
      }
    }
    next();
  };
}
