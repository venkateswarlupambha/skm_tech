import { Router } from 'express';
import { z } from 'zod';
import { DB } from '../db/database.js';
import {
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import { getDateInTimezone, getTimeInTimezone, nowIso } from '../config/timezone.js';
import { getCompanyTimezone } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';

const expectedRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  departmentId: z.number().int().positive().nullable().optional(),
  employeeId: z.number().int().positive().nullable().optional(),
  expectedByTime: z.string().regex(/^\d{2}:\d{2}$/),
  requireDuringShift: z.boolean().default(false),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  isActive: z.boolean().default(true),
});

export function createLoginActivityRoutes(db: DB): Router {
  const router = Router();

  // Admin Login Activity Dashboard & History
  router.get('/', requireAuth, requireAdmin, requirePermission('login_activity', 'view'), async (req, res) => {
    const auth = req.auth!;
    const tz = await getCompanyTimezone(db, auth.companyId);
    const today = getDateInTimezone(new Date(), tz);
    const scope = await getManagedEmployeeScope(db, auth);
    const {
      employeeId,
      date,
      startDate,
      endDate,
      month,
      year,
      eventType,
      accountStatus,
      inactiveDays,
      search,
    } = req.query;

    const conditions: string[] = ['le.company_id = ?'];
    const params: (string | number)[] = [auth.companyId];

    if (scope) {
      conditions.push(`le.employee_id IN (${scope.length ? scope.join(',') : -1})`);
    }
    if (employeeId && Number(employeeId) > 0) {
      conditions.push(`le.employee_id = ?`);
      params.push(Number(employeeId));
    }
    if (date && typeof date === 'string') {
      conditions.push(`substr(le.created_at, 1, 10) = ?`);
      params.push(date);
    }
    if (startDate && typeof startDate === 'string') {
      conditions.push(`substr(le.created_at, 1, 10) >= ?`);
      params.push(startDate);
    }
    if (endDate && typeof endDate === 'string') {
      conditions.push(`substr(le.created_at, 1, 10) <= ?`);
      params.push(endDate);
    }
    if (month && year) {
      const ym = `${year}-${String(month).padStart(2, '0')}`;
      conditions.push(`substr(le.created_at, 1, 7) = ?`);
      params.push(ym);
    } else if (year && typeof year === 'string') {
      conditions.push(`substr(le.created_at, 1, 4) = ?`);
      params.push(year);
    }
    if (eventType && typeof eventType === 'string' && eventType !== 'all') {
      conditions.push(`le.event_type = ?`);
      params.push(eventType);
    }
    if (accountStatus && typeof accountStatus === 'string' && accountStatus !== 'all') {
      conditions.push(`u.status = ?`);
      params.push(accountStatus);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(le.identifier_attempted LIKE ? OR e.full_name LIKE ? OR e.employee_code LIKE ? OR le.ip_address LIKE ?)`);
      params.push(q, q, q, q);
    }

    const events = await db
        .prepare(
        `SELECT le.*, u.username, u.status AS account_status,
                e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM login_events le
         LEFT JOIN users u ON u.id = le.user_id AND u.company_id = le.company_id
         LEFT JOIN employees e ON e.id = le.employee_id AND e.company_id = le.company_id
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = le.company_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY le.created_at DESC
         LIMIT 500`
      )
      .all(...params);

    const empScopeSql = scope ? `AND e.id IN (${scope.length ? scope.join(',') : -1})` : '';

    // Per-employee summary status (Logged In, Logged Out, No Login Recorded, Account Disabled, etc.)
    const employeeSummaries = await db
        .prepare(
        `SELECT e.id AS employee_id, e.employee_code, e.full_name, e.department_id, d.name AS department_name,
                e.employment_status, u.id AS user_id, u.username, u.status AS account_status,
                u.last_login_at, u.last_logout_at, u.failed_login_attempts, u.locked_until,
                (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.termination_reason = 'active' AND s.terminated_at IS NULL) AS active_sessions,
                (SELECT COUNT(*) FROM login_events le2 WHERE le2.user_id = u.id AND le2.event_type = 'login_success' AND substr(le2.created_at, 1, 10) = ?) AS logins_today,
                (SELECT COUNT(*) FROM login_events le3 WHERE le3.user_id = u.id AND le3.event_type IN ('login_failed','account_locked') AND substr(le3.created_at, 1, 10) = ?) AS failed_today
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = e.company_id
         LEFT JOIN users u ON u.id = e.user_id AND u.company_id = e.company_id
         WHERE e.company_id = ? AND e.employment_status != 'archived' ${empScopeSql}
         ORDER BY e.full_name ASC`
      )
      .all(today, today, auth.companyId) as Array<{
      employee_id: number;
      employee_code: string;
      full_name: string;
      department_id: number | null;
      department_name: string | null;
      employment_status: string;
      user_id: number | null;
      username: string | null;
      account_status: string | null;
      last_login_at: string | null;
      last_logout_at: string | null;
      failed_login_attempts: number | null;
      locked_until: string | null;
      active_sessions: number;
      logins_today: number;
      failed_today: number;
    }>;

    // Evaluate expected login rules (distinct from attendance absence!)
    const activeRules = await db
        .prepare(`SELECT * FROM expected_login_rules WHERE company_id = ? AND is_active = TRUE`)
      .all(auth.companyId) as Array<{
      id: number;
      name: string;
      department_id: number | null;
      employee_id: number | null;
      expected_by_time: string;
      require_during_shift: number;
      days_of_week_json: string;
    }>;

    const nowTime = getTimeInTimezone(new Date(), tz).slice(0, 5);
    const dayOfWeek = new Date().getDay();
    const inactiveDaysNum = Number(inactiveDays || 7);
    const inactiveCutoffIso = new Date(Date.now() - inactiveDaysNum * 86_400_000).toISOString();

    const missedLoginAlerts: Array<{
      employeeId: number;
      employeeCode: string;
      fullName: string;
      ruleName: string;
      expectedByTime: string;
    }> = [];

    for (const emp of employeeSummaries) {
      if (emp.employment_status !== 'active' || emp.account_status !== 'active') continue;
      if (emp.logins_today > 0) continue;

      for (const rule of activeRules) {
        const appliesToEmp =
          (rule.employee_id && rule.employee_id === emp.employee_id) ||
          (rule.department_id && rule.department_id === emp.department_id) ||
          (!rule.employee_id && !rule.department_id);
        if (!appliesToEmp) continue;

        const days = JSON.parse(rule.days_of_week_json || '[]') as number[];
        if (!days.includes(dayOfWeek)) continue;

        if (nowTime > rule.expected_by_time) {
          missedLoginAlerts.push({
            employeeId: emp.employee_id,
            employeeCode: emp.employee_code,
            fullName: emp.full_name,
            ruleName: rule.name,
            expectedByTime: rule.expected_by_time,
          });
          break;
        }
      }
    }

    const enrichedSummaries = employeeSummaries.map((s) => {
      let loginStatus = 'No Login Recorded';
      if (!s.user_id || s.account_status !== 'active' || s.employment_status !== 'active') {
        loginStatus = 'Account Disabled';
      } else if (s.locked_until && s.locked_until > nowIso()) {
        loginStatus = 'Account Locked';
      } else if (s.active_sessions > 0) {
        loginStatus = 'Logged In';
      } else if (s.last_logout_at && (!s.last_login_at || s.last_logout_at >= s.last_login_at)) {
        loginStatus = 'Logged Out';
      } else if (s.failed_today > 0 && s.logins_today === 0) {
        loginStatus = 'Login Failed';
      }

      const inactiveForPeriod =
        s.account_status === 'active' &&
        (!s.last_login_at || s.last_login_at < inactiveCutoffIso);

      return { ...s, loginStatus, inactiveForPeriod };
    });

    res.json({
      timezone: tz,
      today,
      events,
      employeeSummaries: enrichedSummaries,
      missedLoginAlerts,
      summary: {
        loggedInToday: enrichedSummaries.filter((s) => s.logins_today > 0).length,
        didNotLogInToday: enrichedSummaries.filter((s) => s.account_status === 'active' && s.logins_today === 0).length,
        activeSessionsNow: enrichedSummaries.reduce((acc, s) => acc + s.active_sessions, 0),
        inactivePeriodCount: enrichedSummaries.filter((s) => s.inactiveForPeriod).length,
        failedAttemptsToday: enrichedSummaries.reduce((acc, s) => acc + s.failed_today, 0),
        missedRuleAlertsCount: missedLoginAlerts.length,
      },
    });
  });

  // Active sessions list & termination
  router.get('/sessions', requireAuth, requireStrictAdmin, async (req, res) => {
    const sessions = await db
        .prepare(
        `SELECT s.id, s.user_id, s.ip_address, s.device_info, s.created_at, s.last_activity_at, s.expires_at,
                u.username, e.full_name AS employee_name, e.employee_code
         FROM sessions s
         JOIN users u ON u.id = s.user_id AND u.company_id = s.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = s.company_id
         WHERE s.company_id = ? AND s.termination_reason = 'active' AND s.terminated_at IS NULL
         ORDER BY s.last_activity_at DESC`
      )
      .all(req.auth!.companyId);
    res.json({ sessions });
  });

  router.post('/sessions/:id/terminate', requireAuth, requireStrictAdmin, async (req, res) => {
    const sessionId = Number(req.params.id);
    const now = nowIso();
    const session = await db.prepare(`SELECT * FROM sessions WHERE id = ? AND company_id = ?`).get(sessionId, req.auth!.companyId) as
      | {
          id: number;
          user_id: number;
          created_at: string;
          login_event_id: number | null;
          ip_address: string;
          user_agent: string;
          device_info: string;
        }
      | undefined;

    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    await db.prepare(
      `UPDATE sessions SET terminated_at = ?, termination_reason = 'admin_terminated' WHERE id = ? AND company_id = ?`
    ).run(now, sessionId, req.auth!.companyId);

    const emp = await db.prepare(`SELECT id FROM employees WHERE user_id = ? AND company_id = ?`).get(session.user_id, req.auth!.companyId) as
      | { id: number }
      | undefined;
    const duration = Math.max(0, Math.round((Date.now() - new Date(session.created_at).getTime()) / 1000));

    if (session.login_event_id) {
      await db.prepare(`UPDATE login_events SET logout_at = ?, duration_seconds = ? WHERE id = ?`).run(
        now,
        duration,
        session.login_event_id
      );
    }

    await db.prepare(
      `INSERT INTO login_events (
        company_id, user_id, employee_id, identifier_attempted, event_type, auth_method,
        ip_address, user_agent, device_info, session_id, login_at, logout_at, duration_seconds, created_at
      ) VALUES (?, ?, ?, 'admin_termination', 'session_terminated', 'session', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      req.auth!.companyId,
      session.user_id,
      emp?.id ?? null,
      session.ip_address,
      session.user_agent,
      session.device_info,
      session.id,
      session.created_at,
      now,
      duration,
      now
    );

    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'SESSION_TERMINATED',
      entityType: 'session',
      entityId: sessionId,
      details: `Admin terminated active session #${sessionId} for user #${session.user_id}`,
      ipAddress: req.ip || '',
    });

    res.json({ ok: true });
  });

  // Expected login rules CRUD
  router.get('/rules', requireAuth, requireAdmin, async (req, res) => {
    const rules = await db
        .prepare(
        `SELECT r.*, d.name AS department_name, e.full_name AS employee_name
         FROM expected_login_rules r
         LEFT JOIN departments d ON d.id = r.department_id AND d.company_id = r.company_id
         LEFT JOIN employees e ON e.id = r.employee_id AND e.company_id = r.company_id
         WHERE r.company_id = ?
         ORDER BY r.id DESC`
      )
      .all(req.auth!.companyId);
    res.json({ rules });
  });

  router.post('/rules', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = expectedRuleSchema.parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO expected_login_rules (company_id, name, department_id, employee_id, expected_by_time, require_during_shift, days_of_week_json, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.auth!.companyId,
          data.name,
          data.departmentId ?? null,
          data.employeeId ?? null,
          data.expectedByTime,
          data.requireDuringShift ? 1 : 0,
          JSON.stringify(data.daysOfWeek),
          data.isActive ? 1 : 0,
          nowIso()
        );
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'EXPECTED_LOGIN_RULE_CREATED',
        entityType: 'expected_login_rule',
        entityId: Number(r.lastInsertRowid),
        details: `Created expected login rule "${data.name}"`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/rules/:id', requireAuth, requireStrictAdmin, async (req, res) => {
    await db.prepare(`DELETE FROM expected_login_rules WHERE id = ? AND company_id = ?`).run(Number(req.params.id), req.auth!.companyId);
    res.json({ ok: true });
  });

  // Employee personal login activity ONLY
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const tz = await getCompanyTimezone(db, auth.companyId);
    const events = await db
        .prepare(
        `SELECT id, event_type, auth_method, device_info, ip_address, failure_reason, login_at, logout_at, duration_seconds, created_at
         FROM login_events
         WHERE company_id = ? AND user_id = ?
         ORDER BY created_at DESC LIMIT 100`
      )
      .all(auth.companyId, auth.userId);
    res.json({ timezone: tz, events });
  });

  return router;
}
