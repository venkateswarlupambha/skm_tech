import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { DB } from '../db/database.js';
import {
  getManagedEmployeeScope,
  isAdminRole,
  requireAdmin,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';

type ReportType = 'attendance' | 'login_activity' | 'shifts' | 'leave' | 'tasks' | 'documents' | 'payslips';

async function queryReportRows(
  db: DB,
  type: ReportType,
  filters: {
    employeeId?: number;
    departmentId?: number;
    startDate?: string;
    endDate?: string;
    month?: string;
    year?: string;
    status?: string;
  },
  scope: number[] | null,
  companyId: number
): Promise<{ columns: string[]; rows: Record<string, unknown>[] }> {
  const empScope = (col: string) => (scope ? `AND ${col} IN (${scope.length ? scope.join(',') : -1})` : '');
  const ym = filters.month && filters.year ? `${filters.year}-${String(filters.month).padStart(2, '0')}` : null;

  if (type === 'attendance') {
    const cond = ['ar.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.employeeId) { cond.push('ar.employee_id = ?'); params.push(filters.employeeId); }
    if (filters.departmentId) { cond.push('e.department_id = ?'); params.push(filters.departmentId); }
    if (filters.startDate) { cond.push('ar.attendance_date >= ?'); params.push(filters.startDate); }
    if (filters.endDate) { cond.push('ar.attendance_date <= ?'); params.push(filters.endDate); }
    if (ym) { cond.push('substr(ar.attendance_date, 1, 7) = ?'); params.push(ym); }
    else if (filters.year) { cond.push('substr(ar.attendance_date, 1, 4) = ?'); params.push(filters.year); }
    if (filters.status && filters.status !== 'all') { cond.push('ar.status = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT e.employee_code AS EmployeeID, e.full_name AS EmployeeName, COALESCE(d.name, '') AS Department,
              ar.attendance_date AS Date, ar.status AS Status, COALESCE(ar.clock_in_at, '') AS ClockIn,
              COALESCE(ar.clock_out_at, '') AS ClockOut, ar.total_break_minutes AS BreakMinutes,
              ROUND(ar.total_work_minutes / 60.0, 2) AS WorkHours, ar.late_minutes AS LateMinutes,
              ar.early_departure_minutes AS EarlyMinutes, ar.record_source AS Source
       FROM attendance_records ar
       JOIN employees e ON e.id = ar.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE ${cond.join(' AND ')} ${empScope('ar.employee_id')}
       ORDER BY ar.attendance_date DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['EmployeeID', 'EmployeeName', 'Department', 'Date', 'Status', 'ClockIn', 'ClockOut', 'BreakMinutes', 'WorkHours', 'LateMinutes', 'EarlyMinutes', 'Source'],
      rows,
    };
  }

  if (type === 'login_activity') {
    const cond = ['le.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.employeeId) { cond.push('le.employee_id = ?'); params.push(filters.employeeId); }
    if (filters.startDate) { cond.push('substr(le.created_at, 1, 10) >= ?'); params.push(filters.startDate); }
    if (filters.endDate) { cond.push('substr(le.created_at, 1, 10) <= ?'); params.push(filters.endDate); }
    if (ym) { cond.push('substr(le.created_at, 1, 7) = ?'); params.push(ym); }
    else if (filters.year) { cond.push('substr(le.created_at, 1, 4) = ?'); params.push(filters.year); }
    if (filters.status && filters.status !== 'all') { cond.push('le.event_type = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT COALESCE(e.employee_code, '') AS EmployeeID, COALESCE(e.full_name, le.identifier_attempted) AS EmployeeName,
              le.event_type AS EventType, COALESCE(le.login_at, '') AS LoginAt, COALESCE(le.logout_at, '') AS LogoutAt,
              COALESCE(le.duration_seconds, 0) AS DurationSeconds, le.device_info AS Device, le.ip_address AS IP,
              le.failure_reason AS Details, le.created_at AS Timestamp
       FROM login_events le
       LEFT JOIN employees e ON e.id = le.employee_id
       WHERE ${cond.join(' AND ')} ${scope ? `AND le.employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
       ORDER BY le.created_at DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['EmployeeID', 'EmployeeName', 'EventType', 'LoginAt', 'LogoutAt', 'DurationSeconds', 'Device', 'IP', 'Details', 'Timestamp'],
      rows,
    };
  }

  if (type === 'shifts') {
    const cond = ['sa.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.employeeId) { cond.push('sa.employee_id = ?'); params.push(filters.employeeId); }
    if (filters.departmentId) { cond.push('sa.department_id = ?'); params.push(filters.departmentId); }
    if (filters.startDate) { cond.push('sa.shift_date >= ?'); params.push(filters.startDate); }
    if (filters.endDate) { cond.push('sa.shift_date <= ?'); params.push(filters.endDate); }
    if (ym) { cond.push('substr(sa.shift_date, 1, 7) = ?'); params.push(ym); }
    else if (filters.year) { cond.push('substr(sa.shift_date, 1, 4) = ?'); params.push(filters.year); }
    if (filters.status && filters.status !== 'all') { cond.push('sa.status = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT e.employee_code AS EmployeeID, e.full_name AS EmployeeName, COALESCE(d.name, '') AS Department,
              sa.shift_date AS ShiftDate, st.name AS ShiftType, sa.start_time AS StartTime, sa.end_time AS EndTime,
              sa.break_minutes AS BreakMinutes, sa.status AS Status
       FROM shift_assignments sa
       JOIN employees e ON e.id = sa.employee_id
       JOIN shift_types st ON st.id = sa.shift_type_id
       LEFT JOIN departments d ON d.id = sa.department_id
       WHERE ${cond.join(' AND ')} ${empScope('sa.employee_id')}
       ORDER BY sa.shift_date DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['EmployeeID', 'EmployeeName', 'Department', 'ShiftDate', 'ShiftType', 'StartTime', 'EndTime', 'BreakMinutes', 'Status'],
      rows,
    };
  }

  if (type === 'leave') {
    const cond = ['lr.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.employeeId) { cond.push('lr.employee_id = ?'); params.push(filters.employeeId); }
    if (filters.departmentId) { cond.push('e.department_id = ?'); params.push(filters.departmentId); }
    if (ym) { cond.push('substr(lr.start_date, 1, 7) = ?'); params.push(ym); }
    else if (filters.year) { cond.push('substr(lr.start_date, 1, 4) = ?'); params.push(filters.year); }
    if (filters.status && filters.status !== 'all') { cond.push('lr.status = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT e.employee_code AS EmployeeID, e.full_name AS EmployeeName, COALESCE(d.name, '') AS Department,
              lt.name AS LeaveType, lr.start_date AS StartDate, lr.end_date AS EndDate,
              lr.total_days AS TotalDays, lr.status AS Status, lr.reason AS Reason
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE ${cond.join(' AND ')} ${empScope('lr.employee_id')}
       ORDER BY lr.start_date DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['EmployeeID', 'EmployeeName', 'Department', 'LeaveType', 'StartDate', 'EndDate', 'TotalDays', 'Status', 'Reason'],
      rows,
    };
  }

  if (type === 'tasks') {
    const cond = ['t.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.departmentId) { cond.push('t.department_id = ?'); params.push(filters.departmentId); }
    if (filters.status && filters.status !== 'all') { cond.push('t.status = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT t.id AS TaskID, t.title AS Title, t.priority AS Priority, t.status AS Status,
              COALESCE(t.due_date, '') AS DueDate, COALESCE(d.name, '') AS Department,
              COALESCE(STRING_AGG(e.full_name, ', '), 'Unassigned') AS Assignees
       FROM tasks t
       LEFT JOIN departments d ON d.id = t.department_id
       LEFT JOIN task_assignments ta ON ta.task_id = t.id
       LEFT JOIN employees e ON e.id = ta.employee_id
       WHERE ${cond.join(' AND ')}
       GROUP BY t.id
       ORDER BY t.created_at DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['TaskID', 'Title', 'Priority', 'Status', 'DueDate', 'Department', 'Assignees'],
      rows,
    };
  }

  if (type === 'documents') {
    const cond = ['d.company_id = ?'];
    const params: (string | number)[] = [companyId];
    if (filters.employeeId) { cond.push('d.owner_employee_id = ?'); params.push(filters.employeeId); }
    if (filters.status && filters.status !== 'all') { cond.push('d.verification_status = ?'); params.push(filters.status); }

    const rows = await db.prepare(
      `SELECT d.id AS DocumentID, d.title AS Title, d.scope AS Scope, COALESCE(dc.name, '') AS Category,
              COALESCE(e.full_name, 'Company') AS Owner, d.verification_status AS VerificationStatus,
              COALESCE(d.verified_at, '') AS VerifiedAt, COALESCE(d.expiry_date, '') AS ExpiryDate
       FROM documents d
       LEFT JOIN document_categories dc ON dc.id = d.category_id
       LEFT JOIN employees e ON e.id = d.owner_employee_id
       WHERE ${cond.join(' AND ')} ${scope ? `AND d.owner_employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
       ORDER BY d.created_at DESC`
    ).all(...params) as Record<string, unknown>[];
    return {
      columns: ['DocumentID', 'Title', 'Scope', 'Category', 'Owner', 'VerificationStatus', 'VerifiedAt', 'ExpiryDate'],
      rows,
    };
  }

  // Payslips (strict Admin only)
  const cond = ['p.company_id = ?'];
  const params: (string | number)[] = [companyId];
  if (filters.employeeId) { cond.push('p.employee_id = ?'); params.push(filters.employeeId); }
  if (filters.year) { cond.push('p.pay_year = ?'); params.push(Number(filters.year)); }
  if (filters.month) { cond.push('p.pay_month = ?'); params.push(Number(filters.month)); }

  const rows = await db.prepare(
    `SELECT e.employee_code AS EmployeeID, e.full_name AS EmployeeName, p.pay_year AS Year, p.pay_month AS Month,
            p.title AS Title, p.status AS Status, p.delivery_status AS DeliveryStatus, p.created_at AS UploadedAt
     FROM payslips p
     JOIN employees e ON e.id = p.employee_id
     WHERE ${cond.join(' AND ')}
     ORDER BY p.pay_year DESC, p.pay_month DESC`
  ).all(...params) as Record<string, unknown>[];
  return {
    columns: ['EmployeeID', 'EmployeeName', 'Year', 'Month', 'Title', 'Status', 'DeliveryStatus', 'UploadedAt'],
    rows,
  };
}

export function createReportRoutes(db: DB): Router {
  const router = Router();

  router.get('/:type', requireAuth, requireAdmin, requirePermission('reports', 'view'), async (req, res) => {
    const type = req.params.type as ReportType;
    const allowed: ReportType[] = ['attendance', 'login_activity', 'shifts', 'leave', 'tasks', 'documents', 'payslips'];
    if (!allowed.includes(type)) {
      res.status(400).json({ error: 'Invalid report type' });
      return;
    }
    if (type === 'payslips' && !isAdminRole(req.auth!.roleName)) {
      res.status(403).json({ error: 'Payslip reports are restricted to Administrators' });
      return;
    }
    const scope = await getManagedEmployeeScope(db, req.auth!);
    const result = await queryReportRows(
      db,
      type,
      {
        employeeId: req.query.employeeId ? Number(req.query.employeeId) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        month: typeof req.query.month === 'string' ? req.query.month : undefined,
        year: typeof req.query.year === 'string' ? req.query.year : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      },
      scope,
      req.auth!.companyId
    );
    res.json(result);
  });

  router.get('/:type/export', requireAuth, requireAdmin, requirePermission('reports', 'export'), async (req, res, next) => {
    try {
      const type = req.params.type as ReportType;
      const format = (typeof req.query.format === 'string' ? req.query.format : 'csv').toLowerCase();
      if (type === 'payslips' && !isAdminRole(req.auth!.roleName)) {
        res.status(403).json({ error: 'Payslip export is restricted to Administrators' });
        return;
      }

      const scope = await getManagedEmployeeScope(db, req.auth!);
      const { columns, rows } = await queryReportRows(
        db,
        type,
        {
          employeeId: req.query.employeeId ? Number(req.query.employeeId) : undefined,
          departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
          startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
          endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
          month: typeof req.query.month === 'string' ? req.query.month : undefined,
          year: typeof req.query.year === 'string' ? req.query.year : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
        },
        scope,
        req.auth!.companyId
      );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'REPORT_EXPORTED',
        entityType: 'report',
        entityId: type,
        details: `Exported ${type} report as ${format.toUpperCase()} (${rows.length} rows)`,
        ipAddress: req.ip || '',
      });

      if (format === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet(type);
        sheet.addRow(columns);
        for (const r of rows) {
          sheet.addRow(columns.map((c) => r[c] ?? ''));
        }
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="teamware_${type}_report.xlsx"`);
        await workbook.xlsx.write(res);
        res.end();
        return;
      }

      if (format === 'pdf') {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="teamware_${type}_report.pdf"`);
        const doc = new PDFDocument({ margin: 32, size: 'A4', layout: 'landscape' });
        doc.pipe(res);
        doc.fontSize(16).text(`${req.auth!.companyName} — ${type.replace('_', ' ').toUpperCase()} REPORT`, { align: 'left' });
        doc.fontSize(9).text(`Generated: ${new Date().toISOString()}   |   Total Rows: ${rows.length}`);
        doc.moveDown(1);
        doc.fontSize(8);
        doc.text(columns.join('  |  '));
        doc.moveDown(0.5);
        for (const r of rows.slice(0, 200)) {
          doc.text(columns.map((c) => String(r[c] ?? '')).join('  |  '));
        }
        doc.end();
        return;
      }

      // Default CSV
      const escapeCsv = (val: unknown) => {
        const s = String(val ?? '');
        return /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [
        columns.map(escapeCsv).join(','),
        ...rows.map((r: Record<string, unknown>) => columns.map((c: string) => escapeCsv(r[c])).join(',')),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="teamware_${type}_report.csv"`);
      res.send(lines.join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
