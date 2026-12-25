import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import {
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';

function countDaysInclusive(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (e < s) return 0;
  return Math.round((e - s) / 86_400_000) + 1;
}

export function createLeaveRoutes(db: DB): Router {
  const router = Router();

  // Leave Types
  router.get('/types', requireAuth, async (_req, res) => {
    const leaveTypes = await db.prepare(`SELECT * FROM leave_types WHERE is_active = TRUE ORDER BY id ASC`).all();
    res.json({ leaveTypes });
  });

  router.post('/types', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          code: z.string().trim().min(2).max(20).toUpperCase(),
          defaultAnnualAllowance: z.number().int().min(0).max(365),
          isPaid: z.boolean().default(true),
        })
        .parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO leave_types (name, code, default_annual_allowance, is_paid, requires_approval, is_active, created_at)
           VALUES (?, ?, ?, ?, TRUE, TRUE, ?)`
        )
        .run(data.name, data.code, data.defaultAnnualAllowance, data.isPaid ? 1 : 0, nowIso());
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Employee: my leave & balances
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.status(404).json({ error: 'No employee profile linked' });
      return;
    }
    const year = String(req.query.year || new Date().getUTCFullYear());
    const requests = await db
        .prepare(
        `SELECT lr.*, lt.name AS leave_type_name, lt.is_paid
         FROM leave_requests lr
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.employee_id = ?
         ORDER BY lr.created_at DESC`
      )
      .all(auth.employeeId);

    const types = await db.prepare(`SELECT * FROM leave_types WHERE is_active = TRUE`).all() as Array<{
      id: number;
      name: string;
      code: string;
      default_annual_allowance: number;
      is_paid: number;
    }>;

    const usedRows = await db
        .prepare(
        `SELECT leave_type_id, COALESCE(SUM(total_days), 0) AS used
         FROM leave_requests
         WHERE employee_id = ? AND status = 'approved' AND substr(start_date, 1, 4) = ?
         GROUP BY leave_type_id`
      )
      .all(auth.employeeId, year) as Array<{ leave_type_id: number; used: number }>;
    const usedMap = new Map(usedRows.map((u) => [u.leave_type_id, u.used]));

    const balances = types.map((t) => ({
      leaveTypeId: t.id,
      name: t.name,
      allowance: t.default_annual_allowance,
      used: usedMap.get(t.id) || 0,
      remaining: Math.max(0, t.default_annual_allowance - (usedMap.get(t.id) || 0)),
    }));

    res.json({ requests, balances });
  });

  // Employee: request leave
  router.post('/request', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const data = z
        .object({
          leaveTypeId: z.number().int().positive(),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          reason: z.string().trim().min(2).max(1000),
        })
        .parse(req.body);

      const totalDays = countDaysInclusive(data.startDate, data.endDate);
      if (totalDays <= 0) {
        res.status(400).json({ error: 'End date must be on or after start date' });
        return;
      }

      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, total_days, reason, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
        .run(auth.employeeId, data.leaveTypeId, data.startDate, data.endDate, totalDays, data.reason, now, now);

      await notifyAdmins(db, {
        category: 'leave',
        title: 'New Leave Request',
        message: `${auth.fullName} requested ${totalDays} day(s) of leave (${data.startDate} to ${data.endDate}).`,
        linkUrl: '/admin/leave',
      });

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'LEAVE_REQUESTED',
        entityType: 'leave_request',
        entityId: Number(r.lastInsertRowid),
        details: `Requested ${totalDays} days (${data.startDate} to ${data.endDate})`,
        ipAddress: req.ip || '',
      });

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Admin: list all leave requests
  router.get('/', requireAuth, requireAdmin, requirePermission('leave', 'view'), async (req, res) => {
    const auth = req.auth!;
    const scope = await getManagedEmployeeScope(db, auth);
    const { status, employeeId, month, year } = req.query;

    const conditions = ['1=1'];
    const params: (string | number)[] = [];
    if (scope) {
      conditions.push(`lr.employee_id IN (${scope.length ? scope.join(',') : -1})`);
    }
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push('lr.status = ?');
      params.push(status);
    }
    if (employeeId && Number(employeeId) > 0) {
      conditions.push('lr.employee_id = ?');
      params.push(Number(employeeId));
    }
    if (month && year) {
      const ym = `${year}-${String(month).padStart(2, '0')}`;
      conditions.push(`(substr(lr.start_date, 1, 7) = ? OR substr(lr.end_date, 1, 7) = ?)`);
      params.push(ym, ym);
    } else if (year && typeof year === 'string') {
      conditions.push(`(substr(lr.start_date, 1, 4) = ? OR substr(lr.end_date, 1, 4) = ?)`);
      params.push(year, year);
    }

    const requests = await db
        .prepare(
        `SELECT lr.*, lt.name AS leave_type_name, lt.is_paid,
                e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM leave_requests lr
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         JOIN employees e ON e.id = lr.employee_id
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY lr.created_at DESC`
      )
      .all(...params);

    res.json({ requests });
  });

  // Admin: create leave record directly
  router.post('/', requireAuth, requireAdmin, requirePermission('leave', 'create'), async (req, res, next) => {
    try {
      const data = z
        .object({
          employeeId: z.number().int().positive(),
          leaveTypeId: z.number().int().positive(),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          reason: z.string().max(1000).optional().default(''),
          status: z.enum(['pending', 'approved', 'rejected']).default('approved'),
        })
        .parse(req.body);
      const totalDays = countDaysInclusive(data.startDate, data.endDate);
      if (totalDays <= 0) {
        res.status(400).json({ error: 'End date must be on or after start date' });
        return;
      }
      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, total_days, reason, status, reviewed_by_user_id, reviewed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.employeeId,
          data.leaveTypeId,
          data.startDate,
          data.endDate,
          totalDays,
          data.reason,
          data.status,
          data.status !== 'pending' ? req.auth!.userId : null,
          data.status !== 'pending' ? now : null,
          now,
          now
        );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'LEAVE_CREATED_ADMIN',
        entityType: 'leave_request',
        entityId: Number(r.lastInsertRowid),
        details: `Admin created leave (${data.status}) for employee #${data.employeeId}`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Admin: approve/reject leave
  router.post('/:id/review', requireAuth, requireAdmin, requirePermission('leave', 'approve'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { decision, reviewNotes } = z
        .object({
          decision: z.enum(['approved', 'rejected']),
          reviewNotes: z.string().max(1000).optional().default(''),
        })
        .parse(req.body);

      const leave = await db.prepare(`SELECT * FROM leave_requests WHERE id = ?`).get(id) as
        | { id: number; employee_id: number; start_date: string; end_date: string }
        | undefined;
      if (!leave) {
        res.status(404).json({ error: 'Leave request not found' });
        return;
      }

      const now = nowIso();
      await withTransaction(db, async (db) => {
        await db.prepare(
          `UPDATE leave_requests SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_notes = ?, updated_at = ? WHERE id = ?`
        ).run(decision, req.auth!.userId, now, reviewNotes, now, id);

        const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ?`).get(leave.employee_id) as
          | { user_id: number | null }
          | undefined;
        if (emp?.user_id) {
          await notifyUser(db, {
            userId: emp.user_id,
            category: 'leave',
            title: `Leave Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
            message: `Your leave (${leave.start_date} to ${leave.end_date}) has been ${decision}.`,
            linkUrl: '/employee/leave',
          });
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: `LEAVE_${decision.toUpperCase()}`,
          entityType: 'leave_request',
          entityId: id,
          details: `${decision} leave request #${id}`,
          reason: reviewNotes,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', requireAuth, requireStrictAdmin, requirePermission('leave', 'delete'), async (req, res) => {
    const id = Number(req.params.id);
    await db.prepare(`DELETE FROM leave_requests WHERE id = ?`).run(id);
    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'LEAVE_DELETED',
      entityType: 'leave_request',
      entityId: id,
      details: `Deleted leave record #${id}`,
      ipAddress: req.ip || '',
    });
    res.json({ ok: true });
  });

  // Holidays (company, public, employee-specific)
  router.get('/holidays', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const { year } = req.query;
    const conditions = ['1=1'];
    const params: (string | number)[] = [];
    if (year && typeof year === 'string') {
      conditions.push('substr(h.holiday_date, 1, 4) = ?');
      params.push(year);
    }
    if (auth.roleName === 'employee') {
      conditions.push(`(h.holiday_type IN ('company', 'public') OR h.employee_id = ?)`);
      params.push(auth.employeeId ?? -1);
    }
    const holidays = await db
        .prepare(
        `SELECT h.*, e.full_name AS employee_name, d.name AS department_name
         FROM holidays h
         LEFT JOIN employees e ON e.id = h.employee_id
         LEFT JOIN departments d ON d.id = h.department_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY h.holiday_date ASC`
      )
      .all(...params);
    res.json({ holidays });
  });

  router.post('/holidays', requireAuth, requireAdmin, requirePermission('holidays', 'create'), async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(150),
          holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          holidayType: z.enum(['company', 'public', 'employee']).default('company'),
          employeeId: z.number().int().positive().nullable().optional(),
          departmentId: z.number().int().positive().nullable().optional(),
          description: z.string().max(500).optional().default(''),
        })
        .parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO holidays (name, holiday_date, holiday_type, employee_id, department_id, description, created_by_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.name,
          data.holidayDate,
          data.holidayType,
          data.employeeId ?? null,
          data.departmentId ?? null,
          data.description,
          req.auth!.userId,
          nowIso()
        );
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'HOLIDAY_CREATED',
        entityType: 'holiday',
        entityId: Number(r.lastInsertRowid),
        details: `Added ${data.holidayType} holiday "${data.name}" on ${data.holidayDate}`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/holidays/:id', requireAuth, requireStrictAdmin, requirePermission('holidays', 'delete'), async (req, res) => {
    await db.prepare(`DELETE FROM holidays WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  return router;
}
