import { Router } from 'express';
import { DB } from '../db/database.js';
import {
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
} from '../middleware/auth.js';
import { getCompanyTimezone, getAllSettings } from '../services/settingsService.js';
import { getDateInTimezone, nowIso } from '../config/timezone.js';

export interface ExpiryItem {
  employeeId: number;
  employeeName: string;
  employeeCode: string | null;
  kind: 'visa' | 'passport' | 'probation';
  label: string;
  date: string;
  daysLeft: number;
  urgency: 'overdue' | 'due30' | 'due90' | 'later';
}

/** Flatten visa/passport/probation dates into one sorted, colour-ready list. */
export function buildExpiries(
  rows: Array<Record<string, unknown>>,
  today: string,
  withinDays: number
): ExpiryItem[] {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const items: ExpiryItem[] = [];
  const push = (row: Record<string, unknown>, kind: ExpiryItem['kind'], label: string, raw: unknown) => {
    if (!raw) return;
    const date = String(raw).slice(0, 10);
    const daysLeft = Math.round((Date.parse(`${date}T00:00:00Z`) - todayMs) / 86_400_000);
    if (Number.isNaN(daysLeft) || daysLeft > withinDays) return;
    if (kind === 'probation' && daysLeft < 0) return; // probation already ended
    items.push({
      employeeId: Number(row.id),
      employeeName: String(row.full_name ?? ''),
      employeeCode: (row.employee_code as string | null) ?? null,
      kind,
      label,
      date,
      daysLeft,
      urgency: daysLeft < 0 ? 'overdue' : daysLeft <= 30 ? 'due30' : daysLeft <= 90 ? 'due90' : 'later',
    });
  };
  for (const row of rows) {
    push(row, 'visa', `Visa${row.visa_type ? ` (${row.visa_type})` : ''}`, row.visa_expiry_date);
    push(row, 'passport', 'Passport', row.passport_expiry_date);
    push(row, 'probation', 'Probation ends', row.probation_end_date);
  }
  return items.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function createDashboardRoutes(db: DB): Router {
  const router = Router();

  router.get('/admin', requireAuth, requireAdmin, async (req, res) => {
    const auth = req.auth!;
    const tz = await getCompanyTimezone(db, auth.companyId);
    const today = getDateInTimezone(new Date(), tz);
    const now = nowIso();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const next7Days = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const next30Days = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    const scope = await getManagedEmployeeScope(db, auth);
    const cid = Number(auth.companyId); // tenant scope for every query below
    const empFilterSql = scope ? `AND id IN (${scope.length ? scope.join(',') : -1})` : '';
    const empIdColFilter = (col: string) =>
      scope ? `AND ${col} IN (${scope.length ? scope.join(',') : -1})` : '';

    const totalEmployees = (
      await db.prepare(`SELECT COUNT(*) AS c FROM employees WHERE company_id = ${cid} ${empFilterSql}`).get() as { c: number }
    ).c;
    const activeEmployees = (
      await db.prepare(`SELECT COUNT(*) AS c FROM employees WHERE company_id = ${cid} AND employment_status = 'active' ${empFilterSql}`)
        .get() as { c: number }
    ).c;
    const inactiveEmployees = (
      await db.prepare(`SELECT COUNT(*) AS c FROM employees WHERE company_id = ${cid} AND employment_status != 'active' ${empFilterSql}`)
        .get() as { c: number }
    ).c;
    const newHires = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM employees WHERE company_id = ${cid} AND start_date >= ? AND employment_status = 'active' ${empFilterSql}`
        )
        .get(thirtyDaysAgo) as { c: number }
    ).c;

    // Attendance today
    const clockedInCount = (
      await db.prepare(
          `SELECT COUNT(DISTINCT employee_id) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const clockedOutCount = (
      await db.prepare(
          `SELECT COUNT(DISTINCT employee_id) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NOT NULL ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const scheduledToday = (
      await db.prepare(
          `SELECT COUNT(DISTINCT employee_id) AS c FROM shift_assignments
           WHERE company_id = ${cid} AND shift_date = ? AND status != 'cancelled' ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const onLeaveToday = (
      await db.prepare(
          `SELECT COUNT(DISTINCT employee_id) AS c FROM leave_requests
           WHERE company_id = ${cid} AND status = 'approved' AND start_date <= ? AND end_date >= ? ${empIdColFilter('employee_id')}`
        )
        .get(today, today) as { c: number }
    ).c;

    // Absent according to attendance rules: scheduled today, not on approved leave, not a holiday today, and no attendance record today
    const isCompanyHolidayToday = Boolean(
      await db.prepare(
          `SELECT 1 FROM holidays WHERE company_id = ${cid} AND holiday_date = ? AND holiday_type IN ('company', 'public') LIMIT 1`
        )
        .get(today)
    );

    const absentToday = isCompanyHolidayToday
      ? 0
      : (
          await db.prepare(
              `SELECT COUNT(DISTINCT sa.employee_id) AS c
               FROM shift_assignments sa
               WHERE sa.company_id = ${cid} AND sa.shift_date = ? AND sa.status = 'scheduled'
                 ${empIdColFilter('sa.employee_id')}
                 AND NOT EXISTS (
                   SELECT 1 FROM attendance_records ar
                   WHERE ar.employee_id = sa.employee_id AND ar.attendance_date = ?
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM leave_requests lr
                   WHERE lr.employee_id = sa.employee_id AND lr.status = 'approved'
                     AND lr.start_date <= ? AND lr.end_date >= ?
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM holidays h
                   WHERE h.holiday_date = ? AND h.holiday_type = 'employee' AND h.employee_id = sa.employee_id
                 )`
            )
            .get(today, today, today, today, today) as { c: number }
        ).c;

    const lateArrivalsToday = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date = ? AND late_minutes > 0 ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const earlyDeparturesToday = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date = ? AND early_departure_minutes > 0 ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const missingClockIns = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date <= ? AND clock_in_at IS NULL AND clock_out_at IS NOT NULL ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c + absentToday;

    const missingClockOuts = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM attendance_records
           WHERE company_id = ${cid} AND attendance_date < ? AND clock_in_at IS NOT NULL AND clock_out_at IS NULL ${empIdColFilter('employee_id')}`
        )
        .get(today) as { c: number }
    ).c;

    const pendingLeaveRequests = (
      await db.prepare(`SELECT COUNT(*) AS c FROM leave_requests WHERE company_id = ${cid} AND status = 'pending' ${empIdColFilter('employee_id')}`)
        .get() as { c: number }
    ).c;

    const pendingDocVerification = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM documents
           WHERE company_id = ${cid} AND verification_status IN ('submitted', 'pending_review', 'requires_info')
           ${scope ? `AND (owner_employee_id IN (${scope.length ? scope.join(',') : -1}))` : ''}`
        )
        .get() as { c: number }
    ).c;

    const pendingSupportMessages = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM support_tickets
           WHERE company_id = ${cid} AND status IN ('open', 'in_progress', 'waiting_for_admin') ${empIdColFilter('employee_id')}`
        )
        .get() as { c: number }
    ).c;

    const pendingTasks = (
      await db.prepare(
          `SELECT COUNT(DISTINCT t.id) AS c FROM tasks t
           LEFT JOIN task_assignments ta ON ta.task_id = t.id AND ta.company_id = t.company_id
           WHERE t.company_id = ${cid} AND t.status IN ('to_do', 'in_progress', 'pending')
           ${scope ? `AND ta.employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}`
        )
        .get() as { c: number }
    ).c;

    const overdueTasks = (
      await db.prepare(
          `SELECT COUNT(DISTINCT t.id) AS c FROM tasks t
           LEFT JOIN task_assignments ta ON ta.task_id = t.id AND ta.company_id = t.company_id
           WHERE t.company_id = ${cid} AND (t.status = 'overdue' OR (t.due_date IS NOT NULL AND t.due_date < ? AND t.status NOT IN ('completed', 'cancelled')))
           ${scope ? `AND ta.employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}`
        )
        .get(today) as { c: number }
    ).c;

    const upcomingShifts = await db
        .prepare(
        `SELECT sa.id, sa.shift_date, sa.start_time, sa.end_time, st.name AS shift_type_name, st.color,
                e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM shift_assignments sa
         JOIN employees e ON e.id = sa.employee_id
         JOIN shift_types st ON st.id = sa.shift_type_id
         LEFT JOIN departments d ON d.id = sa.department_id
         WHERE sa.company_id = ${cid} AND sa.shift_date >= ? AND sa.shift_date <= ? AND sa.status = 'scheduled'
         ${empIdColFilter('sa.employee_id')}
         ORDER BY sa.shift_date ASC, sa.start_time ASC LIMIT 8`
      )
      .all(today, next7Days);

    const upcomingHolidays = await db
        .prepare(
        `SELECT id, name, holiday_date, holiday_type, description
         FROM holidays WHERE company_id = ${cid} AND holiday_date >= ? AND holiday_date <= ?
         ORDER BY holiday_date ASC LIMIT 6`
      )
      .all(today, next30Days);

    const recentLoginActivity = await db
        .prepare(
        `SELECT le.id, le.event_type, le.identifier_attempted, le.device_info, le.ip_address,
                le.login_at, le.logout_at, le.created_at, e.full_name AS employee_name, e.employee_code
         FROM login_events le
         LEFT JOIN employees e ON e.id = le.employee_id AND e.company_id = le.company_id
         WHERE le.company_id = ${cid} ${scope ? `AND (le.employee_id IN (${scope.length ? scope.join(',') : -1}))` : ''}
         ORDER BY le.created_at DESC LIMIT 8`
      )
      .all();

    const failedLoginAttempts24h = (
      await db.prepare(
          `SELECT COUNT(*) AS c FROM login_events
           WHERE company_id = ${cid} AND event_type IN ('login_failed', 'account_locked')
             AND created_at >= ?`
        )
        .get(new Date(Date.now() - 86_400_000).toISOString()) as { c: number }
    ).c;

    const recentEmployeeChanges = await db
        .prepare(
        `SELECT eh.id, eh.event_type, eh.effective_date, eh.details, eh.created_at,
                e.full_name AS employee_name, e.employee_code
         FROM employment_history eh
         JOIN employees e ON e.id = eh.employee_id AND e.company_id = eh.company_id
         WHERE eh.company_id = ${cid} ${empIdColFilter('eh.employee_id')}
         ORDER BY eh.created_at DESC LIMIT 6`
      )
      .all();

    const recentAttendanceChanges = await db
        .prepare(
        `SELECT ac.id, ac.attendance_date, ac.status, ac.reason, ac.created_at,
                e.full_name AS employee_name, e.employee_code
         FROM attendance_corrections ac
         JOIN employees e ON e.id = ac.employee_id AND e.company_id = ac.company_id
         WHERE ac.company_id = ${cid} ${empIdColFilter('ac.employee_id')}
         ORDER BY ac.created_at DESC LIMIT 6`
      )
      .all();

    const recentDocumentUploads = await db
        .prepare(
        `SELECT d.id, d.title, d.scope, d.verification_status, d.created_at,
                e.full_name AS employee_name
         FROM documents d
         LEFT JOIN employees e ON e.id = d.owner_employee_id AND e.company_id = d.company_id
         WHERE d.company_id = ${cid} ${scope ? `AND d.owner_employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
         ORDER BY d.created_at DESC LIMIT 6`
      )
      .all();

    const recentPayslipUploads = await db
        .prepare(
        `SELECT p.id, p.title, p.pay_month, p.pay_year, p.delivery_status, p.created_at,
                e.full_name AS employee_name, e.employee_code
         FROM payslips p
         JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id
         WHERE p.company_id = ${cid} ${empIdColFilter('p.employee_id')}
         ORDER BY p.created_at DESC LIMIT 6`
      )
      .all();

    // Visa / passport / probation expiries — overdue or within 90 days,
    // soonest first, so the dashboard card is impossible to miss.
    const next90Days = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    const expiryRows = await db
        .prepare(
        `SELECT id, full_name, employee_code, visa_type, visa_expiry_date,
                passport_expiry_date, probation_end_date
         FROM employees
         WHERE company_id = ${cid} AND employment_status = 'active' ${empFilterSql}
           AND ((visa_expiry_date IS NOT NULL AND visa_expiry_date <= ?)
             OR (passport_expiry_date IS NOT NULL AND passport_expiry_date <= ?)
             OR (probation_end_date IS NOT NULL AND probation_end_date <= ? AND probation_end_date >= ?))`
      )
      .all(next90Days, next90Days, next90Days, today) as Array<Record<string, unknown>>;
    const expiries = buildExpiries(expiryRows, today, 90).slice(0, 12);

    const recentAdminActivity = await db
        .prepare(
        `SELECT id, actor_name, action, entity_type, entity_id, details, created_at
         FROM audit_logs
         WHERE company_id = ${cid}
         ORDER BY created_at DESC LIMIT 10`
      )
      .all();

    res.json({
      serverTime: now,
      timezone: tz,
      today,
      metrics: {
        totalEmployees,
        activeEmployees,
        inactiveEmployees,
        newHires,
        clockedIn: clockedInCount,
        clockedOut: clockedOutCount,
        scheduledToday,
        absentToday,
        lateArrivals: lateArrivalsToday,
        earlyDepartures: earlyDeparturesToday,
        missingClockIns,
        missingClockOuts,
        onLeave: onLeaveToday,
        pendingLeaveRequests,
        pendingDocVerification,
        pendingSupportMessages,
        pendingTasks,
        overdueTasks,
        failedLoginAttempts24h,
        expiriesDue: expiries.length,
        expiriesOverdue: expiries.filter((x) => x.urgency === 'overdue').length,
      },
      lists: {
        expiries,
        upcomingShifts,
        upcomingHolidays,
        recentLoginActivity,
        recentEmployeeChanges,
        recentAttendanceChanges,
        recentDocumentUploads,
        recentPayslipUploads,
        recentAdminActivity,
      },
    });
  });

  router.get('/employee', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const tz = await getCompanyTimezone(db, auth.companyId);
    const today = getDateInTimezone(new Date(), tz);
    const settings = await getAllSettings(db, auth.companyId);

    if (!auth.employeeId) {
      res.json({
        timezone: tz,
        today,
        hasEmployeeRecord: false,
        settings: { company_name: settings.company_name },
      });
      return;
    }

    const empId = auth.employeeId;
    const todayAttendance = await db
        .prepare(
        `SELECT * FROM attendance_records WHERE company_id = ? AND employee_id = ? AND attendance_date = ? ORDER BY id DESC LIMIT 1`
      )
      .get(auth.companyId, empId, today);

    const openBreak = todayAttendance
      ? await db.prepare(
            `SELECT * FROM attendance_breaks WHERE attendance_id = ? AND break_end_at IS NULL ORDER BY id DESC LIMIT 1`
          )
          .get((todayAttendance as { id: number }).id)
      : null;

    const todayShift = await db
        .prepare(
        `SELECT sa.*, st.name AS shift_type_name, st.color
         FROM shift_assignments sa
         JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE sa.company_id = ? AND sa.employee_id = ? AND sa.shift_date = ? AND sa.status != 'cancelled'
         ORDER BY sa.start_time ASC LIMIT 1`
      )
      .get(auth.companyId, empId, today);

    const upcomingShifts = await db
        .prepare(
        `SELECT sa.*, st.name AS shift_type_name, st.color
         FROM shift_assignments sa
         JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE sa.company_id = ? AND sa.employee_id = ? AND sa.shift_date >= ? AND sa.status = 'scheduled'
         ORDER BY sa.shift_date ASC, sa.start_time ASC LIMIT 5`
      )
      .all(auth.companyId, empId, today);

    const pendingTasks = await db
        .prepare(
        `SELECT t.* FROM tasks t
         JOIN task_assignments ta ON ta.task_id = t.id
         WHERE t.company_id = ? AND ta.employee_id = ? AND t.status NOT IN ('completed', 'cancelled')
         ORDER BY t.due_date ASC LIMIT 5`
      )
      .all(auth.companyId, empId);

    const recentPayslips = await db
        .prepare(
        `SELECT id, title, pay_month, pay_year, created_at, delivery_status
         FROM payslips WHERE company_id = ? AND employee_id = ? AND is_official = TRUE
         ORDER BY pay_year DESC, pay_month DESC LIMIT 4`
      )
      .all(auth.companyId, empId);

    const pendingLeaveCount = (
      await db.prepare(`SELECT COUNT(*) AS c FROM leave_requests WHERE company_id = ? AND employee_id = ? AND status = 'pending'`)
        .get(auth.companyId, empId) as { c: number }
    ).c;

    const announcements = await db
        .prepare(
        `SELECT a.id, a.title, a.content, a.created_at,
                CASE WHEN ar.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
         FROM announcements a
         LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ? AND ar.company_id = a.company_id
         WHERE a.company_id = ? AND a.status = 'published'
           AND (
             a.target_scope = 'all'
             OR (a.target_scope = 'employees' AND a.target_ids_json LIKE ?)
             OR (a.target_scope = 'departments' AND a.target_ids_json LIKE ?)
           )
         ORDER BY a.created_at DESC LIMIT 5`
      )
      .all(auth.userId, auth.companyId, `%${empId}%`, `%${auth.departmentId ?? -999}%`);

    const ownExpiryRow = await db
        .prepare(
        `SELECT id, full_name, employee_code, visa_type, visa_expiry_date,
                passport_expiry_date, probation_end_date
         FROM employees WHERE company_id = ? AND id = ?`
      )
      .get(auth.companyId, empId) as Record<string, unknown> | undefined;
    // Own dates are always shown (even if far away) so they are easy to find.
    const myExpiries = ownExpiryRow ? buildExpiries([ownExpiryRow], today, 36500) : [];

    res.json({
      timezone: tz,
      today,
      hasEmployeeRecord: true,
      myExpiries,
      todayAttendance: todayAttendance || null,
      openBreak: openBreak || null,
      todayShift: todayShift || null,
      upcomingShifts,
      pendingTasks,
      recentPayslips,
      pendingLeaveCount,
      announcements,
    });
  });

  return router;
}
