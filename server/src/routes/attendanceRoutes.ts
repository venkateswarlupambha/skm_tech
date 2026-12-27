import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import {
  diffMinutes,
  getDateInTimezone,
  nowIso,
  parseLocalDateTimeToUtcIso,
  timeStringToMinutes,
} from '../config/timezone.js';
import {
  canAccessEmployee,
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import { getCompanyTimezone, getSetting } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';

async function computeShiftVariances(
  db: DB,
  companyId: number,
  employeeId: number,
  attendanceDate: string,
  clockInIso: string | null,
  clockOutIso: string | null,
  tz: string
): Promise<{ shiftId: number | null; lateMinutes: number; earlyDepartureMinutes: number }> {
  const shift = await db
        .prepare(
      `SELECT id, shift_date, start_time, end_time FROM shift_assignments
       WHERE company_id = ? AND employee_id = ? AND shift_date = ? AND status != 'cancelled'
       ORDER BY start_time ASC LIMIT 1`
    )
    .get(companyId, employeeId, attendanceDate) as
    | { id: number; shift_date: string; start_time: string; end_time: string }
    | undefined;

  if (!shift) {
    return { shiftId: null, lateMinutes: 0, earlyDepartureMinutes: 0 };
  }

  const graceLate = Number(await getSetting(db, 'attendance_grace_minutes', 10, companyId));
  const graceEarly = Number(await getSetting(db, 'early_departure_grace_minutes', 10, companyId));

  let lateMinutes = 0;
  let earlyDepartureMinutes = 0;

  const shiftStartIso = parseLocalDateTimeToUtcIso(shift.shift_date, `${shift.start_time}:00`, tz);
  const startMin = timeStringToMinutes(shift.start_time);
  const endMin = timeStringToMinutes(shift.end_time);
  let endDate = shift.shift_date;
  if (endMin <= startMin) {
    // Overnight shift ends next day
    const d = new Date(`${shift.shift_date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    endDate = d.toISOString().slice(0, 10);
  }
  const shiftEndIso = parseLocalDateTimeToUtcIso(endDate, `${shift.end_time}:00`, tz);

  if (clockInIso) {
    const rawLate = Math.round((new Date(clockInIso).getTime() - new Date(shiftStartIso).getTime()) / 60_000);
    if (rawLate > graceLate) {
      lateMinutes = rawLate;
    }
  }
  if (clockOutIso) {
    const rawEarly = Math.round((new Date(shiftEndIso).getTime() - new Date(clockOutIso).getTime()) / 60_000);
    if (rawEarly > graceEarly) {
      earlyDepartureMinutes = rawEarly;
    }
  }

  return { shiftId: shift.id, lateMinutes, earlyDepartureMinutes };
}

export function createAttendanceRoutes(db: DB): Router {
  const router = Router();

  // Employee self-service: view own attendance (daily/weekly/monthly/yearly)
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.status(404).json({ error: 'No employee profile linked' });
      return;
    }
    const { startDate, endDate, month, year } = req.query;
    const conditions = ['ar.company_id = ?', 'ar.employee_id = ?'];
    const params: (string | number)[] = [auth.companyId, auth.employeeId];

    if (startDate && typeof startDate === 'string') {
      conditions.push('ar.attendance_date >= ?');
      params.push(startDate);
    }
    if (endDate && typeof endDate === 'string') {
      conditions.push('ar.attendance_date <= ?');
      params.push(endDate);
    }
    if (month && year) {
      conditions.push('substr(ar.attendance_date, 1, 7) = ?');
      params.push(`${year}-${String(month).padStart(2, '0')}`);
    } else if (year && typeof year === 'string') {
      conditions.push('substr(ar.attendance_date, 1, 4) = ?');
      params.push(year);
    }

    const records = await db
        .prepare(
        `SELECT ar.*, st.name AS shift_type_name
         FROM attendance_records ar
         LEFT JOIN shift_assignments sa ON sa.id = ar.shift_assignment_id
         LEFT JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY ar.attendance_date DESC, ar.id DESC
         LIMIT 366`
      )
      .all(...params) as Array<Record<string, unknown> & { id: number }>;

    const recordIds = records.map((r) => r.id);
    const breaksMap = new Map<number, unknown[]>();
    if (recordIds.length > 0) {
      const breaks = await db
        .prepare(`SELECT * FROM attendance_breaks WHERE attendance_id IN (${recordIds.join(',')}) ORDER BY break_start_at ASC`)
        .all() as Array<{ attendance_id: number }>;
      for (const b of breaks) {
        const list = breaksMap.get(b.attendance_id) || [];
        list.push(b);
        breaksMap.set(b.attendance_id, list);
      }
    }

    const enriched = records.map((r) => ({ ...r, breaks: breaksMap.get(r.id) || [] }));

    const corrections = await db
        .prepare(`SELECT * FROM attendance_corrections WHERE company_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(auth.companyId, auth.employeeId);

    const openRecord = await db
        .prepare(
        `SELECT * FROM attendance_records
         WHERE employee_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL
         ORDER BY id DESC LIMIT 1`
      )
      .get(auth.employeeId);

    const openBreak = openRecord
      ? await db.prepare(`SELECT * FROM attendance_breaks WHERE attendance_id = ? AND break_end_at IS NULL LIMIT 1`)
          .get((openRecord as { id: number }).id)
      : null;

    res.json({
      timezone: await getCompanyTimezone(db, auth.companyId),
      records: enriched,
      corrections,
      openRecord: openRecord || null,
      openBreak: openBreak || null,
    });
  });

  // Employee Clock In (server-authoritative timestamp)
  router.post('/clock-in', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required to clock in' });
        return;
      }
      const tz = await getCompanyTimezone(db, req.auth!.companyId);
      const now = nowIso();
      const today = getDateInTimezone(now, tz);

      // Prevent duplicate clock-in if an open session already exists (including overnight)
      const openRecord = await db
        .prepare(
          `SELECT id, attendance_date FROM attendance_records
           WHERE employee_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(auth.employeeId) as { id: number; attendance_date: string } | undefined;

      if (openRecord) {
        res.status(409).json({
          error: `You are already clocked in (since ${openRecord.attendance_date}). Please clock out first.`,
        });
        return;
      }

      const existingToday = await db
        .prepare(
          `SELECT id FROM attendance_records WHERE employee_id = ? AND attendance_date = ? AND clock_out_at IS NOT NULL`
        )
        .get(auth.employeeId, today);
      if (existingToday) {
        // Allow second shift only if scheduled; otherwise prevent duplicate
        const scheduledCount = (
          await db.prepare(
              `SELECT COUNT(*) AS c FROM shift_assignments WHERE employee_id = ? AND shift_date = ? AND status != 'cancelled'`
            )
            .get(auth.employeeId, today) as { c: number }
        ).c;
        const attCount = (
          await db.prepare(`SELECT COUNT(*) AS c FROM attendance_records WHERE employee_id = ? AND attendance_date = ?`)
            .get(auth.employeeId, today) as { c: number }
        ).c;
        if (attCount >= Math.max(1, scheduledCount)) {
          res.status(409).json({ error: 'Attendance already recorded for today. Request a correction if needed.' });
          return;
        }
      }

      const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : '';
      const { shiftId, lateMinutes } = await computeShiftVariances(db, auth.companyId, auth.employeeId, today, now, null, tz);
      const status = lateMinutes > 0 ? 'late' : 'clocked_in';

      const r = await db
        .prepare(
          `INSERT INTO attendance_records (
            company_id, employee_id, attendance_date, shift_assignment_id, clock_in_at, status,
            late_minutes, timezone, record_source, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'web_portal', ?, ?, ?)`
        )
        .run(auth.companyId, auth.employeeId, today, shiftId, now, status, lateMinutes, tz, notes, now, now);

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'ATTENDANCE_CLOCK_IN',
        entityType: 'attendance',
        entityId: Number(r.lastInsertRowid),
        details: `Clocked in at ${now} (${tz})`,
        ipAddress: req.ip || '',
      });

      const created = await db.prepare(`SELECT * FROM attendance_records WHERE id = ?`).get(Number(r.lastInsertRowid));
      res.status(201).json({ record: created });
    } catch (err) {
      next(err);
    }
  });

  // Employee Start Break
  router.post('/break-start', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const openRecord = await db
        .prepare(
          `SELECT * FROM attendance_records
           WHERE employee_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(auth.employeeId) as { id: number } | undefined;

      if (!openRecord) {
        res.status(400).json({ error: 'You must clock in before starting a break' });
        return;
      }

      const openBreak = await db
        .prepare(`SELECT id FROM attendance_breaks WHERE attendance_id = ? AND break_end_at IS NULL`)
        .get(openRecord.id);
      if (openBreak) {
        res.status(409).json({ error: 'You are already on an active break' });
        return;
      }

      const now = nowIso();
      const breakType = typeof req.body?.breakType === 'string' ? req.body.breakType.slice(0, 40) : 'regular';

      const bRes = await withTransaction(db, async (db) => {
        const resInsert = await db
        .prepare(
            `INSERT INTO attendance_breaks (company_id, attendance_id, employee_id, break_start_at, break_type, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(auth.companyId, openRecord.id, auth.employeeId, now, breakType, now);
        await db.prepare(`UPDATE attendance_records SET status = 'on_break', updated_at = ? WHERE id = ?`).run(
          now,
          openRecord.id
        );
        return Number(resInsert.lastInsertRowid);
      });

      const brk = await db.prepare(`SELECT * FROM attendance_breaks WHERE id = ?`).get(bRes);
      res.status(201).json({ breakRecord: brk });
    } catch (err) {
      next(err);
    }
  });

  // Employee End Break
  router.post('/break-end', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const openRecord = await db
        .prepare(
          `SELECT * FROM attendance_records
           WHERE employee_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(auth.employeeId) as { id: number; late_minutes: number } | undefined;

      if (!openRecord) {
        res.status(400).json({ error: 'No active attendance session found' });
        return;
      }

      const openBreak = await db
        .prepare(
          `SELECT * FROM attendance_breaks WHERE attendance_id = ? AND break_end_at IS NULL ORDER BY id DESC LIMIT 1`
        )
        .get(openRecord.id) as { id: number; break_start_at: string } | undefined;

      if (!openBreak) {
        res.status(400).json({ error: 'You do not have an active break to end' });
        return;
      }

      const now = nowIso();
      const dur = diffMinutes(openBreak.break_start_at, now);

      await withTransaction(db, async (db) => {
        await db.prepare(`UPDATE attendance_breaks SET break_end_at = ?, duration_minutes = ? WHERE id = ?`).run(
          now,
          dur,
          openBreak.id
        );
        const totalBreak = (
          await db.prepare(`SELECT COALESCE(SUM(duration_minutes), 0) AS s FROM attendance_breaks WHERE attendance_id = ?`)
            .get(openRecord.id) as { s: number }
        ).s;
        await db.prepare(
          `UPDATE attendance_records SET total_break_minutes = ?, status = ?, updated_at = ? WHERE id = ?`
        ).run(totalBreak, openRecord.late_minutes > 0 ? 'late' : 'clocked_in', now, openRecord.id);
      });

      const updated = await db.prepare(`SELECT * FROM attendance_records WHERE id = ?`).get(openRecord.id);
      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  });

  // Employee Clock Out (supports overnight shifts & auto-closes open break if needed)
  router.post('/clock-out', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const openRecord = await db
        .prepare(
          `SELECT * FROM attendance_records
           WHERE employee_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(auth.employeeId) as
        | {
            id: number;
            attendance_date: string;
            clock_in_at: string;
            late_minutes: number;
            timezone: string;
          }
        | undefined;

      if (!openRecord) {
        res.status(400).json({ error: 'Cannot clock out: no active clock-in found' });
        return;
      }

      const now = nowIso();
      const openBreak = await db
        .prepare(`SELECT id FROM attendance_breaks WHERE attendance_id = ? AND break_end_at IS NULL`)
        .get(openRecord.id);
      if (openBreak) {
        res.status(400).json({ error: 'Please end your active break before clocking out' });
        return;
      }

      const totalBreak = (
        await db.prepare(`SELECT COALESCE(SUM(duration_minutes), 0) AS s FROM attendance_breaks WHERE attendance_id = ?`)
          .get(openRecord.id) as { s: number }
      ).s;

      const grossMinutes = diffMinutes(openRecord.clock_in_at, now);
      const netWorkMinutes = Math.max(0, grossMinutes - totalBreak);
      const { earlyDepartureMinutes } = await computeShiftVariances(
        db,
        auth.companyId,
        auth.employeeId,
        openRecord.attendance_date,
        openRecord.clock_in_at,
        now,
        openRecord.timezone
      );

      let finalStatus = 'clocked_out';
      if (earlyDepartureMinutes > 0) finalStatus = 'early_departure';
      else if (openRecord.late_minutes > 0) finalStatus = 'late';

      await db.prepare(
        `UPDATE attendance_records
         SET clock_out_at = ?, total_break_minutes = ?, total_work_minutes = ?,
             early_departure_minutes = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(now, totalBreak, netWorkMinutes, earlyDepartureMinutes, finalStatus, now, openRecord.id);

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'ATTENDANCE_CLOCK_OUT',
        entityType: 'attendance',
        entityId: openRecord.id,
        details: `Clocked out at ${now}; net work ${netWorkMinutes} mins`,
        ipAddress: req.ip || '',
      });

      const updated = await db.prepare(`SELECT * FROM attendance_records WHERE id = ?`).get(openRecord.id);
      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  });

  // Employee request attendance correction
  router.post('/corrections', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const schema = z.object({
        attendanceId: z.number().int().positive().nullable().optional(),
        attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        proposedClockIn: z.string().min(1),
        proposedClockOut: z.string().nullable().optional(),
        proposedBreakMinutes: z.number().int().min(0).max(480).optional().default(0),
        reason: z.string().trim().min(3).max(1000),
      });
      const data = schema.parse(req.body);
      const now = nowIso();

      let origIn: string | null = null;
      let origOut: string | null = null;
      if (data.attendanceId) {
        const rec = await db
        .prepare(`SELECT * FROM attendance_records WHERE id = ? AND employee_id = ?`)
          .get(data.attendanceId, auth.employeeId) as
          | { clock_in_at: string | null; clock_out_at: string | null }
          | undefined;
        if (!rec) {
          res.status(404).json({ error: 'Attendance record not found' });
          return;
        }
        origIn = rec.clock_in_at;
        origOut = rec.clock_out_at;
      }

      const r = await db
        .prepare(
          `INSERT INTO attendance_corrections (
            company_id, attendance_id, employee_id, attendance_date, requested_by_user_id,
            original_clock_in, original_clock_out, proposed_clock_in, proposed_clock_out,
            proposed_break_minutes, reason, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(
          auth.companyId,
          data.attendanceId ?? null,
          auth.employeeId,
          data.attendanceDate,
          auth.userId,
          origIn,
          origOut,
          data.proposedClockIn,
          data.proposedClockOut ?? null,
          data.proposedBreakMinutes,
          data.reason,
          now
        );

      await notifyAdmins(db, {
        category: 'attendance',
        title: 'Attendance Correction Request',
        message: `${auth.fullName} requested an attendance correction for ${data.attendanceDate}.`,
        linkUrl: '/admin/attendance',
      }, auth.companyId);

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'ATTENDANCE_CORRECTION_REQUESTED',
        entityType: 'attendance_correction',
        entityId: Number(r.lastInsertRowid),
        details: `Requested correction for ${data.attendanceDate}`,
        reason: data.reason,
        ipAddress: req.ip || '',
      });

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Admin: list all attendance records
  router.get('/', requireAuth, requireAdmin, requirePermission('attendance', 'view'), async (req, res) => {
    const auth = req.auth!;
    const scope = await getManagedEmployeeScope(db, auth);
    const { employeeId, departmentId, date, startDate, endDate, month, year, status } = req.query;

    const conditions = ['ar.company_id = ?'];
    const params: (string | number)[] = [auth.companyId];

    if (scope) {
      conditions.push(`ar.employee_id IN (${scope.length ? scope.join(',') : -1})`);
    }
    if (employeeId && Number(employeeId) > 0) {
      conditions.push('ar.employee_id = ?');
      params.push(Number(employeeId));
    }
    if (departmentId && Number(departmentId) > 0) {
      conditions.push('e.department_id = ?');
      params.push(Number(departmentId));
    }
    if (date && typeof date === 'string') {
      conditions.push('ar.attendance_date = ?');
      params.push(date);
    }
    if (startDate && typeof startDate === 'string') {
      conditions.push('ar.attendance_date >= ?');
      params.push(startDate);
    }
    if (endDate && typeof endDate === 'string') {
      conditions.push('ar.attendance_date <= ?');
      params.push(endDate);
    }
    if (month && year) {
      conditions.push('substr(ar.attendance_date, 1, 7) = ?');
      params.push(`${year}-${String(month).padStart(2, '0')}`);
    } else if (year && typeof year === 'string') {
      conditions.push('substr(ar.attendance_date, 1, 4) = ?');
      params.push(year);
    }
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push('ar.status = ?');
      params.push(status);
    }

    const records = await db
        .prepare(
        `SELECT ar.*, e.full_name AS employee_name, e.employee_code, d.name AS department_name,
                st.name AS shift_type_name
         FROM attendance_records ar
         JOIN employees e ON e.id = ar.employee_id AND e.company_id = ar.company_id
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = ar.company_id
         LEFT JOIN shift_assignments sa ON sa.id = ar.shift_assignment_id AND sa.company_id = ar.company_id
         LEFT JOIN shift_types st ON st.id = sa.shift_type_id AND st.company_id = ar.company_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY ar.attendance_date DESC, ar.id DESC
         LIMIT 500`
      )
      .all(...params);

    const corrections = await db
        .prepare(
        `SELECT ac.*, e.full_name AS employee_name, e.employee_code
         FROM attendance_corrections ac
         JOIN employees e ON e.id = ac.employee_id AND e.company_id = ac.company_id
         WHERE ac.company_id = ? ${scope ? `AND ac.employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
         ORDER BY ac.created_at DESC LIMIT 200`
      )
      .all(auth.companyId);

    res.json({ timezone: await getCompanyTimezone(db, auth.companyId), records, corrections });
  });

  // Admin: add missing attendance record
  router.post('/', requireAuth, requireStrictAdmin, requirePermission('attendance', 'create'), async (req, res, next) => {
    try {
      const schema = z.object({
        employeeId: z.number().int().positive(),
        attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        clockInAt: z.string().min(1),
        clockOutAt: z.string().nullable().optional(),
        totalBreakMinutes: z.number().int().min(0).max(480).optional().default(0),
        status: z
          .enum(['clocked_in', 'clocked_out', 'late', 'early_departure', 'incomplete', 'absent', 'holiday', 'on_leave'])
          .optional(),
        notes: z.string().max(1000).optional().default(''),
      });
      const data = schema.parse(req.body);
      if (!(await canAccessEmployee(db, req.auth!, data.employeeId))) {
        res.status(400).json({ error: 'Employee not found in your company' }); return;
      }
      const tz = await getCompanyTimezone(db, req.auth!.companyId);
      const now = nowIso();
      const clockInIso = data.clockInAt.includes('T')
        ? data.clockInAt
        : parseLocalDateTimeToUtcIso(data.attendanceDate, data.clockInAt.length === 5 ? `${data.clockInAt}:00` : data.clockInAt, tz);
      const clockOutIso = data.clockOutAt
        ? data.clockOutAt.includes('T')
          ? data.clockOutAt
          : parseLocalDateTimeToUtcIso(data.attendanceDate, data.clockOutAt.length === 5 ? `${data.clockOutAt}:00` : data.clockOutAt, tz)
        : null;

      const gross = clockOutIso ? diffMinutes(clockInIso, clockOutIso) : 0;
      const net = clockOutIso ? Math.max(0, gross - data.totalBreakMinutes) : 0;
      const { shiftId, lateMinutes, earlyDepartureMinutes } = await computeShiftVariances(
        db,
        req.auth!.companyId,
        data.employeeId,
        data.attendanceDate,
        clockInIso,
        clockOutIso,
        tz
      );
      const derivedStatus = data.status || (clockOutIso ? 'clocked_out' : 'clocked_in');

      const r = await db
        .prepare(
          `INSERT INTO attendance_records (
            company_id, employee_id, attendance_date, shift_assignment_id, clock_in_at, clock_out_at,
            status, late_minutes, early_departure_minutes, total_work_minutes, total_break_minutes,
            timezone, record_source, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin_manual', ?, ?, ?)`
        )
        .run(
          req.auth!.companyId,
          data.employeeId,
          data.attendanceDate,
          shiftId,
          clockInIso,
          clockOutIso,
          derivedStatus,
          lateMinutes,
          earlyDepartureMinutes,
          net,
          data.totalBreakMinutes,
          tz,
          data.notes,
          now,
          now
        );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ATTENDANCE_ADMIN_CREATED',
        entityType: 'attendance',
        entityId: Number(r.lastInsertRowid),
        details: `Admin added attendance record for employee #${data.employeeId} on ${data.attendanceDate}`,
        newValue: data,
        ipAddress: req.ip || '',
      });

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Admin: edit attendance record (preserves original snapshot in corrections & audit log)
  router.put('/:id', requireAuth, requireStrictAdmin, requirePermission('attendance', 'edit'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.prepare(`SELECT * FROM attendance_records WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | (Record<string, unknown> & {
            employee_id: number;
            attendance_date: string;
            clock_in_at: string | null;
            clock_out_at: string | null;
            total_break_minutes: number;
            timezone: string;
          })
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Attendance record not found' });
        return;
      }

      const schema = z.object({
        clockInAt: z.string().nullable().optional(),
        clockOutAt: z.string().nullable().optional(),
        totalBreakMinutes: z.number().int().min(0).max(480).optional(),
        status: z
          .enum(['clocked_in', 'on_break', 'clocked_out', 'late', 'early_departure', 'incomplete', 'absent', 'holiday', 'on_leave'])
          .optional(),
        notes: z.string().max(1000).optional(),
        reason: z.string().trim().min(2).max(500),
      });
      const data = schema.parse(req.body);
      const now = nowIso();
      const tz = existing.timezone || await getCompanyTimezone(db, req.auth!.companyId);

      const newClockIn = data.clockInAt !== undefined ? data.clockInAt : existing.clock_in_at;
      const newClockOut = data.clockOutAt !== undefined ? data.clockOutAt : existing.clock_out_at;
      const newBreak = data.totalBreakMinutes !== undefined ? data.totalBreakMinutes : existing.total_break_minutes;

      const netWork =
        newClockIn && newClockOut ? Math.max(0, diffMinutes(newClockIn, newClockOut) - newBreak) : 0;

      const { lateMinutes, earlyDepartureMinutes } = await computeShiftVariances(
        db,
        req.auth!.companyId,
        existing.employee_id,
        existing.attendance_date,
        newClockIn,
        newClockOut,
        tz
      );

      await withTransaction(db, async (db) => {
        // Preserve original snapshot in attendance_corrections as an approved admin edit
        await db.prepare(
          `INSERT INTO attendance_corrections (
            company_id, attendance_id, employee_id, attendance_date, requested_by_user_id,
            original_clock_in, original_clock_out, proposed_clock_in, proposed_clock_out,
            proposed_break_minutes, reason, status, reviewed_by_user_id, reviewed_at, review_notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, 'Direct Admin edit', ?)`
        ).run(
          req.auth!.companyId,
          id,
          existing.employee_id,
          existing.attendance_date,
          req.auth!.userId,
          existing.clock_in_at,
          existing.clock_out_at,
          newClockIn,
          newClockOut,
          newBreak,
          data.reason,
          req.auth!.userId,
          now,
          now
        );

        await db.prepare(
          `UPDATE attendance_records
           SET clock_in_at = ?, clock_out_at = ?, total_break_minutes = ?, total_work_minutes = ?,
               late_minutes = ?, early_departure_minutes = ?,
               status = COALESCE(?, status), notes = COALESCE(?, notes),
                is_corrected = 1, updated_at = ?
           WHERE id = ? AND company_id = ?`
        ).run(
          newClockIn,
          newClockOut,
          newBreak,
          netWork,
          lateMinutes,
          earlyDepartureMinutes,
          data.status ?? null,
          data.notes ?? null,
          now,
          id,
          req.auth!.companyId
        );

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'ATTENDANCE_CORRECTED',
          entityType: 'attendance',
          entityId: id,
          details: `Admin corrected attendance #${id} (${existing.attendance_date})`,
          previousValue: existing,
          newValue: { newClockIn, newClockOut, newBreak, netWork },
          reason: data.reason,
          ipAddress: req.ip || '',
        });
      });

      const updated = await db.prepare(`SELECT * FROM attendance_records WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId);
      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  });

  // Admin review employee correction request
  router.post('/corrections/:id/review', requireAuth, requireAdmin, requirePermission('attendance', 'approve'), async (req, res, next) => {
    try {
      const corrId = Number(req.params.id);
      const { decision, reviewNotes } = z
        .object({
          decision: z.enum(['approved', 'rejected']),
          reviewNotes: z.string().max(1000).optional().default(''),
        })
        .parse(req.body);

      const corr = await db.prepare(`SELECT * FROM attendance_corrections WHERE id = ? AND company_id = ?`).get(corrId, req.auth!.companyId) as
        | {
            id: number;
            attendance_id: number | null;
            employee_id: number;
            attendance_date: string;
            proposed_clock_in: string | null;
            proposed_clock_out: string | null;
            proposed_break_minutes: number | null;
            status: string;
          }
        | undefined;

      if (!corr) {
        res.status(404).json({ error: 'Correction request not found' });
        return;
      }
      if (!(await canAccessEmployee(db, req.auth!, corr.employee_id))) {
        res.status(403).json({ error: 'Access denied to this correction request' });
        return;
      }
      if (corr.status !== 'pending') {
        res.status(400).json({ error: 'Correction request has already been reviewed' });
        return;
      }

      const now = nowIso();
      const tz = await getCompanyTimezone(db, req.auth!.companyId);

      await withTransaction(db, async (db) => {
        await db.prepare(
          `UPDATE attendance_corrections
           SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_notes = ?
           WHERE id = ? AND company_id = ?`
        ).run(decision, req.auth!.userId, now, reviewNotes, corrId, req.auth!.companyId);

        if (decision === 'approved') {
          const breakMins = corr.proposed_break_minutes ?? 0;
          const clockIn = corr.proposed_clock_in;
          const clockOut = corr.proposed_clock_out;
          const netWork = clockIn && clockOut ? Math.max(0, diffMinutes(clockIn, clockOut) - breakMins) : 0;

          if (corr.attendance_id) {
            await db.prepare(
              `UPDATE attendance_records
               SET clock_in_at = ?, clock_out_at = ?, total_break_minutes = ?, total_work_minutes = ?,
                   status = ?, is_corrected = TRUE, updated_at = ?
               WHERE id = ? AND company_id = ?`
            ).run(clockIn, clockOut, breakMins, netWork, clockOut ? 'clocked_out' : 'clocked_in', now, corr.attendance_id, req.auth!.companyId);
          } else {
            await db.prepare(
              `INSERT INTO attendance_records (
                company_id, employee_id, attendance_date, clock_in_at, clock_out_at, status,
                total_work_minutes, total_break_minutes, timezone, record_source, is_corrected, notes, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin_manual', TRUE, 'Approved correction', ?, ?)`
            ).run(
              req.auth!.companyId,
              corr.employee_id,
              corr.attendance_date,
              clockIn,
              clockOut,
              clockOut ? 'clocked_out' : 'clocked_in',
              netWork,
              breakMins,
              tz,
              now,
              now
            );
          }
        }

        const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(corr.employee_id, req.auth!.companyId) as
          | { user_id: number | null }
          | undefined;
        if (emp?.user_id) {
          await notifyUser(db, {
            userId: emp.user_id,
            category: 'attendance',
            title: `Attendance Correction ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
            message: `Your attendance correction for ${corr.attendance_date} was ${decision}.`,
            linkUrl: '/employee/attendance',
          });
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: `ATTENDANCE_CORRECTION_${decision.toUpperCase()}`,
          entityType: 'attendance_correction',
          entityId: corrId,
          details: `${decision} attendance correction for ${corr.attendance_date}`,
          reason: reviewNotes,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
