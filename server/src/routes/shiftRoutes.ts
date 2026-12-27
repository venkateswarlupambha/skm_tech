import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { nowIso, timeStringToMinutes } from '../config/timezone.js';
import {
  canAccessEmployee,
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import { getSetting } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getShiftWindowMinutes(dateStr: string, startTime: string, endTime: string): { start: number; end: number } {
  const baseDay = Math.floor(new Date(`${dateStr}T00:00:00Z`).getTime() / 60_000);
  const s = timeStringToMinutes(startTime);
  let e = timeStringToMinutes(endTime);
  if (e <= s) e += 1440; // overnight crossing midnight
  return { start: baseDay + s, end: baseDay + e };
}

async function detectShiftConflicts(
  db: DB,
  companyId: number,
  employeeId: number,
  shiftDate: string,
  startTime: string,
  endTime: string,
  excludeShiftId?: number
): Promise<string[]> {
  const warnings: string[] = [];
  const window = getShiftWindowMinutes(shiftDate, startTime, endTime);
  if (window.end - window.start <= 0 || window.end - window.start > 24 * 60) {
    warnings.push('Invalid shift duration');
  }

  const prevDay = addDays(shiftDate, -1);
  const nextDay = addDays(shiftDate, 1);
  const minRestHours = Number(await getSetting(db, 'min_rest_hours_between_shifts', 11, companyId));
  const minRestMins = minRestHours * 60;

  const nearby = await db
        .prepare(
      `SELECT id, shift_date, start_time, end_time FROM shift_assignments
       WHERE company_id = ? AND employee_id = ? AND shift_date BETWEEN ? AND ? AND status != 'cancelled'
       ${excludeShiftId ? 'AND id != ?' : ''}`
    )
    .all(...(excludeShiftId ? [companyId, employeeId, prevDay, nextDay, excludeShiftId] : [companyId, employeeId, prevDay, nextDay])) as Array<{
    id: number;
    shift_date: string;
    start_time: string;
    end_time: string;
  }>;

  for (const other of nearby) {
    const oWin = getShiftWindowMinutes(other.shift_date, other.start_time, other.end_time);
    if (window.start < oWin.end && window.end > oWin.start) {
      warnings.push(
        other.shift_date === shiftDate && other.start_time === startTime
          ? `Duplicate shift on ${other.shift_date}`
          : `Overlaps with existing shift on ${other.shift_date} (${other.start_time}-${other.end_time})`
      );
    } else {
      const gapBefore = window.start - oWin.end;
      const gapAfter = oWin.start - window.end;
      const gap = gapBefore >= 0 ? gapBefore : gapAfter;
      if (gap >= 0 && gap < minRestMins) {
        warnings.push(
          `Rest period (${(gap / 60).toFixed(1)}h) is below configured minimum (${minRestHours}h) near ${other.shift_date}`
        );
      }
    }
  }
  return warnings;
}

function generateRecurringDates(params: {
  startDate: string;
  endDate: string;
  frequency: 'daily' | 'weekly' | 'fortnightly' | 'monthly' | 'custom';
  intervalValue: number;
  daysOfWeek: number[];
  dayOfMonth?: number | null;
  excludedDates: string[];
}): string[] {
  const excluded = new Set(params.excludedDates);
  const dates: string[] = [];
  let current = new Date(`${params.startDate}T00:00:00Z`);
  const end = new Date(`${params.endDate}T00:00:00Z`);
  const maxIterations = 2000;
  let guard = 0;

  const startTimeMs = current.getTime();
  while (current <= end && guard < maxIterations) {
    guard++;
    const iso = current.toISOString().slice(0, 10);
    const dow = current.getUTCDay();
    const dom = current.getUTCDate();
    const daysSinceStart = Math.round((current.getTime() - startTimeMs) / 86_400_000);
    const weeksSinceStart = Math.floor(daysSinceStart / 7);

    let match = false;
    if (params.frequency === 'daily') {
      match = daysSinceStart % Math.max(1, params.intervalValue) === 0;
    } else if (params.frequency === 'weekly') {
      match = params.daysOfWeek.includes(dow) && weeksSinceStart % Math.max(1, params.intervalValue) === 0;
    } else if (params.frequency === 'fortnightly') {
      match = params.daysOfWeek.includes(dow) && weeksSinceStart % 2 === 0;
    } else if (params.frequency === 'monthly') {
      const targetDom = params.dayOfMonth || new Date(`${params.startDate}T00:00:00Z`).getUTCDate();
      match = dom === targetDom;
    } else if (params.frequency === 'custom') {
      match = daysSinceStart % Math.max(1, params.intervalValue) === 0;
    }

    if (match && !excluded.has(iso)) {
      dates.push(iso);
    }
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

export function createShiftRoutes(db: DB): Router {
  const router = Router();

  // Shift Types
  router.get('/types', requireAuth, async (req, res) => {
    const shiftTypes = await db.prepare(`SELECT * FROM shift_types WHERE company_id = ? AND is_active = TRUE ORDER BY is_default DESC, name ASC`).all(req.auth!.companyId);
    res.json({ shiftTypes });
  });

  router.post('/types', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          startTime: z.string().regex(/^\d{2}:\d{2}$/),
          endTime: z.string().regex(/^\d{2}:\d{2}$/),
          breakMinutes: z.number().int().min(0).max(240).default(60),
          color: z.string().trim().max(20).default('#2563eb'),
          description: z.string().max(400).optional().default(''),
        })
        .parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO shift_types (company_id, name, start_time, end_time, break_minutes, color, description, is_default, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, FALSE, TRUE, ?)`
        )
        .run(req.auth!.companyId, data.name, data.startTime, data.endTime, data.breakMinutes, data.color, data.description, nowIso());
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'SHIFT_TYPE_CREATED',
        entityType: 'shift_type',
        entityId: Number(r.lastInsertRowid),
        details: `Created shift type "${data.name}"`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/types/:id', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          startTime: z.string().regex(/^\d{2}:\d{2}$/),
          endTime: z.string().regex(/^\d{2}:\d{2}$/),
          breakMinutes: z.number().int().min(0).max(240),
          color: z.string().trim().max(20),
          description: z.string().max(400).optional().default(''),
        })
        .parse(req.body);
      await db.prepare(
        `UPDATE shift_types SET name = ?, start_time = ?, end_time = ?, break_minutes = ?, color = ?, description = ? WHERE id = ? AND company_id = ?`
      ).run(data.name, data.startTime, data.endTime, data.breakMinutes, data.color, data.description, id, req.auth!.companyId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Calendar & Rota endpoint (supports any year/month/week/day — historical, current, future)
  router.get('/calendar', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const { startDate, endDate, employeeId, departmentId, shiftTypeId } = req.query;
    if (!startDate || !endDate || typeof startDate !== 'string' || typeof endDate !== 'string') {
      res.status(400).json({ error: 'startDate and endDate (YYYY-MM-DD) are required' });
      return;
    }

    const scope = await getManagedEmployeeScope(db, auth);
    const conditions = ['sa.company_id = ?', 'sa.shift_date >= ?', 'sa.shift_date <= ?'];
    const params: (string | number)[] = [auth.companyId, startDate, endDate];

    if (auth.roleName === 'employee') {
      conditions.push('sa.employee_id = ?');
      params.push(auth.employeeId ?? -1);
    } else if (scope) {
      conditions.push(`sa.employee_id IN (${scope.length ? scope.join(',') : -1})`);
    }

    if (employeeId && Number(employeeId) > 0) {
      conditions.push('sa.employee_id = ?');
      params.push(Number(employeeId));
    }
    if (departmentId && Number(departmentId) > 0) {
      conditions.push('sa.department_id = ?');
      params.push(Number(departmentId));
    }
    if (shiftTypeId && Number(shiftTypeId) > 0) {
      conditions.push('sa.shift_type_id = ?');
      params.push(Number(shiftTypeId));
    }

    const shifts = await db
        .prepare(
        `SELECT sa.*, st.name AS shift_type_name, st.color,
                e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM shift_assignments sa
         JOIN shift_types st ON st.id = sa.shift_type_id
         JOIN employees e ON e.id = sa.employee_id
         LEFT JOIN departments d ON d.id = sa.department_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY sa.shift_date ASC, sa.start_time ASC`
      )
      .all(...params);

    const holidays = await db
        .prepare(
        `SELECT h.*, e.full_name AS employee_name
         FROM holidays h
         LEFT JOIN employees e ON e.id = h.employee_id AND e.company_id = h.company_id
         WHERE h.company_id = ? AND h.holiday_date >= ? AND h.holiday_date <= ?
         ORDER BY h.holiday_date ASC`
      )
      .all(auth.companyId, startDate, endDate);

    const leaveConditions = [`lr.company_id = ?`, `lr.status = 'approved'`, `lr.end_date >= ?`, `lr.start_date <= ?`];
    const leaveParams: (string | number)[] = [auth.companyId, startDate, endDate];
    if (auth.roleName === 'employee') {
      leaveConditions.push('lr.employee_id = ?');
      leaveParams.push(auth.employeeId ?? -1);
    } else if (scope) {
      leaveConditions.push(`lr.employee_id IN (${scope.length ? scope.join(',') : -1})`);
    }

    const leaves = await db
        .prepare(
        `SELECT lr.*, lt.name AS leave_type_name, e.full_name AS employee_name, e.employee_code
         FROM leave_requests lr
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         JOIN employees e ON e.id = lr.employee_id
         WHERE ${leaveConditions.join(' AND ')}`
      )
      .all(...leaveParams);

    res.json({ shifts, holidays, leaves });
  });

  // Create single shift or bulk assign to employees / department
  router.post('/assign', requireAuth, requireAdmin, requirePermission('shifts', 'assign'), async (req, res, next) => {
    try {
      const schema = z.object({
        employeeIds: z.array(z.number().int().positive()).optional(),
        departmentId: z.number().int().positive().nullable().optional(),
        shiftTypeId: z.number().int().positive(),
        dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1),
        startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        breakMinutes: z.number().int().min(0).max(240).optional(),
        notes: z.string().max(500).optional().default(''),
        allowConflicts: z.boolean().optional().default(false),
      });
      const data = schema.parse(req.body);

      const shiftType = await db.prepare(`SELECT * FROM shift_types WHERE id = ? AND company_id = ?`).get(data.shiftTypeId, req.auth!.companyId) as
        | { id: number; name: string; start_time: string; end_time: string; break_minutes: number }
        | undefined;
      if (!shiftType) {
        res.status(404).json({ error: 'Shift type not found' });
        return;
      }

      const startTime = data.startTime || shiftType.start_time;
      const endTime = data.endTime || shiftType.end_time;
      const breakMins = data.breakMinutes ?? shiftType.break_minutes;

      let targetEmpIds = data.employeeIds || [];
      if (targetEmpIds.length === 0 && data.departmentId) {
        targetEmpIds = (
          await db.prepare(`SELECT id FROM employees WHERE company_id = ? AND department_id = ? AND employment_status = 'active'`)
            .all(req.auth!.companyId, data.departmentId) as { id: number }[]
        ).map((e) => e.id);
      }
      if (targetEmpIds.length === 0) {
        res.status(400).json({ error: 'Select at least one employee or department' });
        return;
      }
      {
        const inCompany = await db.prepare(
          `SELECT id FROM employees WHERE company_id = ? AND id IN (${targetEmpIds.map(() => '?').join(',')})`
        ).all(req.auth!.companyId, ...targetEmpIds) as { id: number }[];
        if (inCompany.length !== new Set(targetEmpIds).size) {
          res.status(400).json({ error: 'One or more employees are not in your company' });
          return;
        }
      }

      const conflicts: Array<{ employeeId: number; date: string; warnings: string[] }> = [];
      for (const empId of targetEmpIds) {
        for (const d of data.dates) {
          const w = await detectShiftConflicts(db, req.auth!.companyId, empId, d, startTime, endTime);
          if (w.length > 0) {
            conflicts.push({ employeeId: empId, date: d, warnings: w });
          }
        }
      }

      if (conflicts.length > 0 && !data.allowConflicts) {
        res.status(409).json({
          error: 'Shift conflicts detected',
          conflicts,
        });
        return;
      }

      const now = nowIso();
      const createdIds: number[] = [];
      await withTransaction(db, async (db) => {
        const insert = await db.prepare(
          `INSERT INTO shift_assignments (
            company_id, employee_id, department_id, shift_type_id, shift_date, start_time, end_time,
            break_minutes, status, notes, created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`
        );
        for (const empId of targetEmpIds) {
          const emp = await db.prepare(`SELECT user_id, department_id FROM employees WHERE id = ? AND company_id = ?`).get(empId, req.auth!.companyId) as
            | { user_id: number | null; department_id: number | null }
            | undefined;
          for (const d of data.dates) {
            const r = await insert.run(
              req.auth!.companyId,
              empId,
              data.departmentId ?? emp?.department_id ?? null,
              shiftType.id,
              d,
              startTime,
              endTime,
              breakMins,
              data.notes,
              req.auth!.userId,
              now,
              now
            );
            createdIds.push(Number(r.lastInsertRowid));
          }
          if (emp?.user_id) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'shift',
              title: 'New Shift Assigned',
              message: `${shiftType.name} (${startTime}-${endTime}) assigned for ${data.dates.length} day(s).`,
              linkUrl: '/employee/rota',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'SHIFTS_ASSIGNED',
          entityType: 'shift_assignment',
          details: `Assigned ${createdIds.length} shift(s) (${shiftType.name})`,
          ipAddress: req.ip || '',
        });
      });

      res.status(201).json({ createdCount: createdIds.length, createdIds, conflicts });
    } catch (err) {
      next(err);
    }
  });

  // Recurring shift creation (supports daily, weekly, fortnightly, monthly, custom, entire year, multiple years)
  router.post('/recurring', requireAuth, requireAdmin, requirePermission('shifts', 'assign'), async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(2).max(150),
        shiftTypeId: z.number().int().positive(),
        employeeIds: z.array(z.number().int().positive()).optional(),
        departmentId: z.number().int().positive().nullable().optional(),
        frequency: z.enum(['daily', 'weekly', 'fortnightly', 'monthly', 'custom']),
        intervalValue: z.number().int().min(1).max(365).default(1),
        daysOfWeek: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5]),
        dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        excludedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).default([]),
        notes: z.string().max(500).optional().default(''),
      });
      const data = schema.parse(req.body);
      const shiftType = await db.prepare(`SELECT * FROM shift_types WHERE id = ? AND company_id = ?`).get(data.shiftTypeId, req.auth!.companyId) as
        | { id: number; name: string; start_time: string; end_time: string; break_minutes: number }
        | undefined;
      if (!shiftType) {
        res.status(404).json({ error: 'Shift type not found' });
        return;
      }

      let targetEmpIds = data.employeeIds || [];
      if (targetEmpIds.length === 0 && data.departmentId) {
        targetEmpIds = (
          await db.prepare(`SELECT id FROM employees WHERE company_id = ? AND department_id = ? AND employment_status = 'active'`)
            .all(req.auth!.companyId, data.departmentId) as { id: number }[]
        ).map((e) => e.id);
      }
      if (targetEmpIds.length === 0) {
        res.status(400).json({ error: 'Select at least one employee or department' });
        return;
      }
      {
        const inCompany = await db.prepare(
          `SELECT id FROM employees WHERE company_id = ? AND id IN (${targetEmpIds.map(() => '?').join(',')})`
        ).all(req.auth!.companyId, ...targetEmpIds) as { id: number }[];
        if (inCompany.length !== new Set(targetEmpIds).size) {
          res.status(400).json({ error: 'One or more employees are not in your company' });
          return;
        }
      }

      const dates = generateRecurringDates({
        startDate: data.startDate,
        endDate: data.endDate,
        frequency: data.frequency,
        intervalValue: data.intervalValue,
        daysOfWeek: data.daysOfWeek,
        dayOfMonth: data.dayOfMonth,
        excludedDates: data.excludedDates,
      });

      const now = nowIso();
      let ruleId = 0;
      let createdCount = 0;

      await withTransaction(db, async (db) => {
        const ruleRes = await db
        .prepare(
            `INSERT INTO recurring_shift_rules (
              company_id, name, shift_type_id, employee_id, department_id, frequency, interval_value,
              days_of_week_json, day_of_month, start_date, end_date, excluded_dates_json, notes, created_by_user_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.auth!.companyId,
            data.name,
            shiftType.id,
            targetEmpIds.length === 1 ? targetEmpIds[0] : null,
            data.departmentId ?? null,
            data.frequency,
            data.intervalValue,
            JSON.stringify(data.daysOfWeek),
            data.dayOfMonth ?? null,
            data.startDate,
            data.endDate,
            JSON.stringify(data.excludedDates),
            data.notes,
            req.auth!.userId,
            now
          );
        ruleId = Number(ruleRes.lastInsertRowid);

        const insertShift = await db.prepare(
          `INSERT INTO shift_assignments (
            company_id, employee_id, department_id, shift_type_id, recurring_rule_id, shift_date,
            start_time, end_time, break_minutes, status, notes, created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`
        );

        for (const empId of targetEmpIds) {
          const emp = await db.prepare(`SELECT user_id, department_id FROM employees WHERE id = ? AND company_id = ?`).get(empId, req.auth!.companyId) as
            | { user_id: number | null; department_id: number | null }
            | undefined;
          for (const d of dates) {
            const exists = await db
        .prepare(
                `SELECT 1 FROM shift_assignments WHERE company_id = ? AND employee_id = ? AND shift_date = ? AND start_time = ? AND status != 'cancelled'`
              )
              .get(req.auth!.companyId, empId, d, shiftType.start_time);
            if (!exists) {
              await insertShift.run(
                req.auth!.companyId,
                empId,
                data.departmentId ?? emp?.department_id ?? null,
                shiftType.id,
                ruleId,
                d,
                shiftType.start_time,
                shiftType.end_time,
                shiftType.break_minutes,
                data.notes,
                req.auth!.userId,
                now,
                now
              );
              createdCount++;
            }
          }
          if (emp?.user_id) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'shift',
              title: 'Recurring Rota Assigned',
              message: `${data.name} (${shiftType.name}) scheduled from ${data.startDate} to ${data.endDate}.`,
              linkUrl: '/employee/rota',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'RECURRING_SHIFT_CREATED',
          entityType: 'recurring_shift_rule',
          entityId: ruleId,
          details: `Created recurring schedule "${data.name}" (${createdCount} shifts generated)`,
          ipAddress: req.ip || '',
        });
      });

      res.status(201).json({ ruleId, datesCount: dates.length, createdCount });
    } catch (err) {
      next(err);
    }
  });

  // Copy previous week or previous month
  router.post('/copy-period', requireAuth, requireAdmin, requirePermission('shifts', 'assign'), async (req, res, next) => {
    try {
      const { sourceStartDate, sourceEndDate, targetStartDate, departmentId } = z
        .object({
          sourceStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          sourceEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          targetStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          departmentId: z.number().int().positive().nullable().optional(),
        })
        .parse(req.body);

      const offsetDays = Math.round(
        (new Date(`${targetStartDate}T00:00:00Z`).getTime() - new Date(`${sourceStartDate}T00:00:00Z`).getTime()) /
          86_400_000
      );

      const sourceShifts = await db
        .prepare(
          `SELECT * FROM shift_assignments
           WHERE company_id = ? AND shift_date BETWEEN ? AND ? AND status != 'cancelled'
           ${departmentId ? 'AND department_id = ?' : ''}`
        )
        .all(...(departmentId ? [req.auth!.companyId, sourceStartDate, sourceEndDate, departmentId] : [req.auth!.companyId, sourceStartDate, sourceEndDate])) as Array<{
        employee_id: number;
        department_id: number | null;
        shift_type_id: number;
        shift_date: string;
        start_time: string;
        end_time: string;
        break_minutes: number;
        notes: string;
      }>;

      const now = nowIso();
      let copied = 0;
      await withTransaction(db, async (db) => {
        const ins = await db.prepare(
          `INSERT INTO shift_assignments (
            company_id, employee_id, department_id, shift_type_id, shift_date, start_time, end_time,
            break_minutes, status, notes, created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`
        );
        for (const s of sourceShifts) {
          const newDate = addDays(s.shift_date, offsetDays);
          const dup = await db
        .prepare(
              `SELECT 1 FROM shift_assignments WHERE company_id = ? AND employee_id = ? AND shift_date = ? AND start_time = ? AND status != 'cancelled'`
            )
            .get(req.auth!.companyId, s.employee_id, newDate, s.start_time);
          if (!dup) {
            await ins.run(
              req.auth!.companyId,
              s.employee_id,
              s.department_id,
              s.shift_type_id,
              newDate,
              s.start_time,
              s.end_time,
              s.break_minutes,
              s.notes,
              req.auth!.userId,
              now,
              now
            );
            copied++;
          }
        }
        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'SHIFTS_COPIED_PERIOD',
          entityType: 'shift_assignment',
          details: `Copied ${copied} shifts from ${sourceStartDate}..${sourceEndDate} starting ${targetStartDate}`,
          ipAddress: req.ip || '',
        });
      });

      res.json({ copiedCount: copied });
    } catch (err) {
      next(err);
    }
  });

  // Update shift (single occurrence or entire recurring series)
  router.put('/:id', requireAuth, requireAdmin, requirePermission('shifts', 'edit'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z
        .object({
          shiftTypeId: z.number().int().positive().optional(),
          shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
          endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
          breakMinutes: z.number().int().min(0).max(240).optional(),
          status: z.enum(['scheduled', 'completed', 'cancelled']).optional(),
          notes: z.string().max(500).optional(),
          applyToSeries: z.boolean().optional().default(false),
        })
        .parse(req.body);

      const shift = await db.prepare(`SELECT * FROM shift_assignments WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | {
            id: number;
            employee_id: number;
            shift_type_id: number;
            recurring_rule_id: number | null;
            shift_date: string;
            start_time: string;
            end_time: string;
          }
        | undefined;
      if (!shift) {
        res.status(404).json({ error: 'Shift not found' });
        return;
      }
      if (data.shiftTypeId) {
        const st = await db.prepare(`SELECT id FROM shift_types WHERE id = ? AND company_id = ?`).get(data.shiftTypeId, req.auth!.companyId);
        if (!st) { res.status(400).json({ error: 'Shift type not found in your company' }); return; }
      }

      const now = nowIso();
      if (data.applyToSeries && shift.recurring_rule_id) {
        await db.prepare(
          `UPDATE shift_assignments
           SET shift_type_id = COALESCE(?, shift_type_id),
               start_time = COALESCE(?, start_time),
               end_time = COALESCE(?, end_time),
               break_minutes = COALESCE(?, break_minutes),
               status = COALESCE(?, status),
               notes = COALESCE(?, notes),
               updated_at = ?
           WHERE company_id = ? AND recurring_rule_id = ? AND shift_date >= ?`
        ).run(
          data.shiftTypeId ?? null,
          data.startTime ?? null,
          data.endTime ?? null,
          data.breakMinutes ?? null,
          data.status ?? null,
          data.notes ?? null,
          now,
          req.auth!.companyId,
          shift.recurring_rule_id,
          shift.shift_date
        );
      } else {
        await db.prepare(
          `UPDATE shift_assignments
           SET shift_type_id = COALESCE(?, shift_type_id),
               shift_date = COALESCE(?, shift_date),
               start_time = COALESCE(?, start_time),
               end_time = COALESCE(?, end_time),
               break_minutes = COALESCE(?, break_minutes),
               status = COALESCE(?, status),
               notes = COALESCE(?, notes),
               is_override = TRUE,
               updated_at = ?
           WHERE id = ? AND company_id = ?`
        ).run(
          data.shiftTypeId ?? null,
          data.shiftDate ?? null,
          data.startTime ?? null,
          data.endTime ?? null,
          data.breakMinutes ?? null,
          data.status ?? null,
          data.notes ?? null,
          now,
          id,
          req.auth!.companyId
        );
      }

      const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(shift.employee_id, req.auth!.companyId) as
        | { user_id: number | null }
        | undefined;
      if (emp?.user_id) {
        await notifyUser(db, {
          userId: emp.user_id,
          category: 'shift',
          title: data.status === 'cancelled' ? 'Shift Cancelled' : 'Shift Updated',
          message: `Your shift on ${data.shiftDate || shift.shift_date} was updated.`,
          linkUrl: '/employee/rota',
        });
      }

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'SHIFT_UPDATED',
        entityType: 'shift_assignment',
        entityId: id,
        details: `Updated shift #${id}`,
        newValue: data,
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Delete shift (or entire recurring series)
  router.delete('/:id', requireAuth, requireAdmin, requirePermission('shifts', 'delete'), async (req, res) => {
    const id = Number(req.params.id);
    const series = req.query.series === 'true';
    const shift = await db.prepare(`SELECT * FROM shift_assignments WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
      | { id: number; recurring_rule_id: number | null; employee_id: number; shift_date: string }
      | undefined;
    if (!shift) {
      res.status(404).json({ error: 'Shift not found' });
      return;
    }

    if (series && shift.recurring_rule_id) {
      await db.prepare(`DELETE FROM shift_assignments WHERE recurring_rule_id = ? AND company_id = ?`).run(shift.recurring_rule_id, req.auth!.companyId);
      await db.prepare(`DELETE FROM recurring_shift_rules WHERE id = ? AND company_id = ?`).run(shift.recurring_rule_id, req.auth!.companyId);
    } else {
      await db.prepare(`DELETE FROM shift_assignments WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
    }

    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'SHIFT_DELETED',
      entityType: 'shift_assignment',
      entityId: id,
      details: `Deleted shift #${id} (${shift.shift_date})`,
      ipAddress: req.ip || '',
    });

    res.json({ ok: true });
  });

  // Availability endpoints
  router.get('/availability', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (auth.roleName === 'employee') {
      const rows = await db
        .prepare(`SELECT * FROM employee_availability WHERE company_id = ? AND employee_id = ? ORDER BY id DESC`)
        .all(auth.companyId, auth.employeeId ?? -1);
      res.json({ availability: rows });
      return;
    }
    const rows = await db
        .prepare(
        `SELECT ea.*, e.full_name AS employee_name, e.employee_code
         FROM employee_availability ea
         JOIN employees e ON e.id = ea.employee_id AND e.company_id = ea.company_id
         WHERE ea.company_id = ?
         ORDER BY ea.created_at DESC LIMIT 200`
      )
      .all(auth.companyId);
    res.json({ availability: rows });
  });

  router.post('/availability', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const data = z
        .object({
          dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
          specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
          isAvailable: z.boolean().default(true),
          preferredStartTime: z.string().max(10).nullable().optional(),
          preferredEndTime: z.string().max(10).nullable().optional(),
          notes: z.string().max(500).optional().default(''),
        })
        .parse(req.body);

      const r = await db
        .prepare(
          `INSERT INTO employee_availability (company_id, employee_id, day_of_week, specific_date, is_available, preferred_start_time, preferred_end_time, notes, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(
          auth.companyId,
          auth.employeeId,
          data.dayOfWeek ?? null,
          data.specificDate ?? null,
          data.isAvailable ? 1 : 0,
          data.preferredStartTime ?? null,
          data.preferredEndTime ?? null,
          data.notes,
          nowIso()
        );
      await notifyAdmins(db, {
        category: 'shift',
        title: 'Availability Submitted',
        message: `${auth.fullName} submitted a new availability preference.`,
        linkUrl: '/admin/calendar',
      }, auth.companyId);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/availability/:id/review', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { status } = z.object({ status: z.enum(['approved', 'rejected']) }).parse(req.body);
      const row = await db.prepare(`SELECT employee_id FROM employee_availability WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { employee_id: number }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Availability entry not found' });
        return;
      }
      await db.prepare(
        `UPDATE employee_availability SET status = ?, reviewed_by_user_id = ?, reviewed_at = ? WHERE id = ? AND company_id = ?`
      ).run(status, req.auth!.userId, nowIso(), id, req.auth!.companyId);

      const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(row.employee_id, req.auth!.companyId) as
        | { user_id: number | null }
        | undefined;
      if (emp?.user_id) {
        await notifyUser(db, {
          userId: emp.user_id,
          category: 'shift',
          title: `Availability ${status}`,
          message: `Your availability preference was ${status}.`,
          linkUrl: '/employee/rota',
        });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Shift Swap endpoints
  router.get('/swaps', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const where = auth.roleName === 'employee'
      ? 'WHERE ss.company_id = ? AND (ss.requester_employee_id = ? OR ss.target_employee_id = ?)'
      : 'WHERE ss.company_id = ?';
    const params = auth.roleName === 'employee'
      ? [auth.companyId, auth.employeeId ?? -1, auth.employeeId ?? -1]
      : [auth.companyId];

    const swaps = await db
        .prepare(
        `SELECT ss.*, req_e.full_name AS requester_name, req_e.employee_code AS requester_code,
                tgt_e.full_name AS target_name, tgt_e.employee_code AS target_code,
                rs.shift_date AS requester_shift_date, rs.start_time AS requester_start_time, rs.end_time AS requester_end_time,
                ts.shift_date AS target_shift_date, ts.start_time AS target_start_time, ts.end_time AS target_end_time
         FROM shift_swaps ss
         JOIN employees req_e ON req_e.id = ss.requester_employee_id
         LEFT JOIN employees tgt_e ON tgt_e.id = ss.target_employee_id
         JOIN shift_assignments rs ON rs.id = ss.requester_shift_id
         LEFT JOIN shift_assignments ts ON ts.id = ss.target_shift_id
         ${where}
         ORDER BY ss.created_at DESC LIMIT 200`
      )
      .all(...params);
    res.json({ swaps });
  });

  router.post('/swaps', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const data = z
        .object({
          requesterShiftId: z.number().int().positive(),
          targetEmployeeId: z.number().int().positive().nullable().optional(),
          targetShiftId: z.number().int().positive().nullable().optional(),
          reason: z.string().trim().min(2).max(500),
        })
        .parse(req.body);

      const reqShift = await db
        .prepare(`SELECT * FROM shift_assignments WHERE id = ? AND employee_id = ? AND company_id = ?`)
        .get(data.requesterShiftId, auth.employeeId, auth.companyId);
      if (!reqShift) {
        res.status(403).json({ error: 'You can only request swaps for your own shifts' });
        return;
      }

      if (data.targetEmployeeId) {
        // Peer target: only require same company (canAccessEmployee would
        // reject a colleague the requester does not manage).
        const target = await db.prepare(`SELECT id FROM employees WHERE id = ? AND company_id = ?`)
          .get(data.targetEmployeeId, auth.companyId);
        if (!target) { res.status(400).json({ error: 'Target employee not found in your company' }); return; }
      }
      if (data.targetShiftId) {
        const ts = await db.prepare(`SELECT id FROM shift_assignments WHERE id = ? AND company_id = ?`).get(data.targetShiftId, auth.companyId);
        if (!ts) { res.status(400).json({ error: 'Target shift not found in your company' }); return; }
      }
      const r = await db
        .prepare(
          `INSERT INTO shift_swaps (company_id, requester_employee_id, requester_shift_id, target_employee_id, target_shift_id, reason, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(
          auth.companyId,
          auth.employeeId,
          data.requesterShiftId,
          data.targetEmployeeId ?? null,
          data.targetShiftId ?? null,
          data.reason,
          nowIso()
        );

      await notifyAdmins(db, {
        category: 'shift',
        title: 'Shift Swap Request',
        message: `${auth.fullName} requested a shift swap.`,
        linkUrl: '/admin/calendar',
      }, auth.companyId);

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/swaps/:id/review', requireAuth, requireAdmin, requirePermission('shifts', 'approve'), async (req, res, next) => {
    try {
      const swapId = Number(req.params.id);
      const { decision, reviewNotes } = z
        .object({
          decision: z.enum(['approved', 'rejected']),
          reviewNotes: z.string().max(500).optional().default(''),
        })
        .parse(req.body);

      const swap = await db.prepare(`SELECT * FROM shift_swaps WHERE id = ? AND company_id = ?`).get(swapId, req.auth!.companyId) as
        | {
            id: number;
            requester_employee_id: number;
            requester_shift_id: number;
            target_employee_id: number | null;
            target_shift_id: number | null;
            status: string;
          }
        | undefined;
      if (!swap) {
        res.status(404).json({ error: 'Shift swap not found' });
        return;
      }
      if (swap.status !== 'pending') {
        res.status(400).json({ error: 'Shift swap already reviewed' });
        return;
      }

      const now = nowIso();
      await withTransaction(db, async (db) => {
        await db.prepare(
          `UPDATE shift_swaps SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_notes = ? WHERE id = ? AND company_id = ?`
        ).run(decision, req.auth!.userId, now, reviewNotes, swapId, req.auth!.companyId);

        if (decision === 'approved' && swap.target_employee_id) {
          await db.prepare(`UPDATE shift_assignments SET employee_id = ?, is_override = 1, updated_at = ? WHERE id = ? AND company_id = ?`).run(
            swap.target_employee_id,
            now,
            swap.requester_shift_id,
            req.auth!.companyId
          );
          if (swap.target_shift_id) {
            await db.prepare(`UPDATE shift_assignments SET employee_id = ?, is_override = 1, updated_at = ? WHERE id = ? AND company_id = ?`).run(
              swap.requester_employee_id,
              now,
              swap.target_shift_id,
              req.auth!.companyId
            );
          }
        }

        const empIds = [swap.requester_employee_id, swap.target_employee_id].filter(Boolean) as number[];
        for (const eid of empIds) {
          const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(eid, req.auth!.companyId) as
            | { user_id: number | null }
            | undefined;
          if (emp?.user_id) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'shift',
              title: `Shift Swap ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
              message: `Shift swap request #${swapId} was ${decision}.`,
              linkUrl: '/employee/rota',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: `SHIFT_SWAP_${decision.toUpperCase()}`,
          entityType: 'shift_swap',
          entityId: swapId,
          details: `Shift swap #${swapId} ${decision}`,
          reason: reviewNotes,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // List peers (minimal name + id only) for employee shift swap selection
  router.get('/swap-peers', requireAuth, async (req, res) => {
    const peers = await db
        .prepare(
        `SELECT id, employee_code, full_name FROM employees
         WHERE company_id = ? AND employment_status = 'active' AND id != ? ORDER BY full_name ASC`
      )
      .all(req.auth!.companyId, req.auth!.employeeId ?? -1);
    res.json({ peers });
  });

  return router;
}
