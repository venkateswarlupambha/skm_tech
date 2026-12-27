import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { diffMinutes, nowIso, parseLocalDateTimeToUtcIso } from '../config/timezone.js';
import { requireAdmin, requireAuth, requirePermission } from '../middleware/auth.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  resolvePrivateStoragePath,
  sendPrivateFile,
} from '../storage/fileStorage.js';
import { getCompanyTimezone } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';

interface ParsedSheet {
  headers: string[];
  rows: Record<string, string>[];
}

function normalizeCellValue(val: ExcelJS.CellValue): string {
  if (val == null) return '';
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text;
    if ('result' in val && val.result != null) return String(val.result);
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
  }
  return String(val).trim();
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Read an uploaded import file from wherever it is stored. Supabase-stored
 * files (supabase://…) are downloaded to a temp file, parsed, then the temp
 * copy is deleted; local files are read in place.
 */
async function readStoredSpreadsheet(storageDir: string, storedPath: string, ext: string): Promise<ParsedSheet> {
  const absPath = await resolvePrivateStoragePath(storageDir, storedPath);
  const isTemp = storedPath.startsWith('supabase://');
  try {
    return await readSpreadsheet(absPath, ext);
  } finally {
    if (isTemp) fs.rmSync(absPath, { force: true });
  }
}

async function readSpreadsheet(absPath: string, ext: string): Promise<ParsedSheet> {
  if (ext === '.csv') {
    const content = fs.readFileSync(absPath, 'utf8').replace(/^\uFEFF/, '');
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { headers: [], rows: [] };
    const headers = parseCsvLine(lines[0]);
    const rows = lines.slice(1).map((line) => {
      const cells = parseCsvLine(line);
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = cells[idx] ?? '';
      });
      return obj;
    });
    return { headers, rows };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(absPath);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return { headers: [], rows: [] };

  const headers: string[] = [];
  const rows: Record<string, string>[] = [];

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const values = (row.values as ExcelJS.CellValue[]).slice(1).map(normalizeCellValue);
    if (rowNumber === 1) {
      values.forEach((v, i) => headers.push(v || `Column_${i + 1}`));
    } else {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = values[i] ?? '';
      });
      if (Object.values(obj).some((v) => v !== '')) {
        rows.push(obj);
      }
    }
  });
  return { headers, rows };
}

function guessMapping(headers: string[]): Record<string, string> {
  const find = (patterns: string[]) =>
    headers.find((h) => patterns.some((p) => h.toLowerCase().includes(p))) || '';
  return {
    employeeCode: find(['employee id', 'emp id', 'employee_code', 'emp code', 'id']),
    employeeName: find(['employee name', 'full name', 'name']),
    date: find(['date', 'work date', 'attendance date']),
    clockIn: find(['clock in', 'clock_in', 'in time', 'start']),
    clockOut: find(['clock out', 'clock_out', 'out time', 'end']),
    breakMinutes: find(['break', 'break mins', 'break minutes']),
    totalHours: find(['total hours', 'hours', 'duration']),
    shift: find(['shift']),
    department: find(['department', 'dept']),
  };
}

function normalizeDateStr(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function normalizeTimeStr(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(11, 16);
  const hm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hm) {
    return `${hm[1].padStart(2, '0')}:${hm[2]}`;
  }
  return null;
}

export function createTimesheetRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadImport = createUploadMiddleware(config.storageDir, 'imports', 20 * 1024 * 1024);

  // Import history
  router.get('/', requireAuth, requireAdmin, requirePermission('timesheets', 'view'), async (req, res) => {
    const imports = await db
        .prepare(
        `SELECT ti.*, COALESCE(e.full_name, u.username, 'System') AS imported_by_name
         FROM timesheet_imports ti
         LEFT JOIN users u ON u.id = ti.imported_by_user_id AND u.company_id = ti.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = ti.company_id
         WHERE ti.company_id = ?
         ORDER BY ti.created_at DESC LIMIT 100`
      )
      .all(req.auth!.companyId);
    res.json({ imports });
  });

  // Calendar-like monthly attendance/timesheet summary
  router.get('/calendar', requireAuth, requireAdmin, requirePermission('timesheets', 'view'), async (req, res) => {
    const month = String(req.query.month || '').trim(); // YYYY-MM
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'month=YYYY-MM is required' });
      return;
    }
    const rows = await db
      .prepare(
        `SELECT ar.attendance_date AS date,
                COUNT(*)::int AS records,
                COUNT(DISTINCT ar.employee_id)::int AS employees,
                COALESCE(SUM(ar.total_work_minutes),0)::int AS total_work_minutes,
                COALESCE(SUM(CASE WHEN ar.status = 'late' THEN 1 ELSE 0 END),0)::int AS late_count
         FROM attendance_records ar
         WHERE ar.company_id = ? AND substr(ar.attendance_date,1,7) = ?
         GROUP BY ar.attendance_date
         ORDER BY ar.attendance_date ASC`
      )
      .all(req.auth!.companyId, month);
    res.json({ month, days: rows });
  });

  // Simple timesheet file upload (store original securely; no row import)
  router.post('/upload', requireAuth, requireAdmin, requirePermission('timesheets', 'import'), uploadImport.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a file' });
        return;
      }
      const ext = path.extname(req.file.originalname).toLowerCase().replace('.', '') || 'file';
      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      const now = nowIso();
      const r = await db.prepare(
        `INSERT INTO timesheet_imports (
          company_id, filename, stored_path, file_type, total_rows, imported_rows, updated_rows, skipped_rows, error_rows,
          column_mapping_json, status, imported_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, '{}', 'preview', ?, ?)`
      ).run(req.auth!.companyId, req.file.originalname, relPath, ext, req.auth!.userId, now);
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'TIMESHEET_FILE_UPLOADED',
        entityType: 'timesheet_import',
        entityId: Number(r.lastInsertRowid),
        details: `Uploaded timesheet file ${req.file.originalname}`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Step 1-4: Upload & Preview CSV/XLSX
  router.post('/preview', requireAuth, requireAdmin, requirePermission('timesheets', 'import'), uploadImport.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a CSV or XLSX file' });
        return;
      }
      const ext = path.extname(req.file.originalname).toLowerCase();
      const sheet = await readStoredSpreadsheet(config.storageDir, getRelativeStoragePath(config.storageDir, req.file.path), ext);
      if (sheet.headers.length === 0 || sheet.rows.length === 0) {
        res.status(400).json({ error: 'The uploaded file is empty or has no data rows' });
        return;
      }

      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      const suggestedMapping = guessMapping(sheet.headers);
      const now = nowIso();

      const r = await db
        .prepare(
          `INSERT INTO timesheet_imports (
            company_id, filename, stored_path, file_type, total_rows, column_mapping_json, status, imported_by_user_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'preview', ?, ?)`
        )
        .run(
          req.auth!.companyId,
          req.file.originalname,
          relPath,
          ext.replace('.', ''),
          sheet.rows.length,
          JSON.stringify(suggestedMapping),
          req.auth!.userId,
          now
        );

      res.status(201).json({
        importId: Number(r.lastInsertRowid),
        filename: req.file.originalname,
        totalRows: sheet.rows.length,
        headers: sheet.headers,
        suggestedMapping,
        previewRows: sheet.rows.slice(0, 20),
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 5-18: Validate with Admin column mapping
  router.post('/:importId/validate', requireAuth, requireAdmin, requirePermission('timesheets', 'import'), async (req, res, next) => {
    try {
      const importId = Number(req.params.importId);
      const imp = await db.prepare(`SELECT * FROM timesheet_imports WHERE id = ? AND company_id = ?`).get(importId, req.auth!.companyId) as
        | { id: number; stored_path: string; file_type: string }
        | undefined;
      if (!imp) {
        res.status(404).json({ error: 'Import session not found' });
        return;
      }

      const mapping = z
        .object({
          employeeCode: z.string().optional().default(''),
          employeeName: z.string().optional().default(''),
          date: z.string().min(1, 'Date column mapping is required'),
          clockIn: z.string().optional().default(''),
          clockOut: z.string().optional().default(''),
          breakMinutes: z.string().optional().default(''),
          totalHours: z.string().optional().default(''),
          shift: z.string().optional().default(''),
          department: z.string().optional().default(''),
        })
        .parse(req.body.mapping);

      const sheet = await readStoredSpreadsheet(config.storageDir, imp.stored_path, `.${imp.file_type}`);

      const employees = await db.prepare(`SELECT id, employee_code, full_name FROM employees WHERE company_id = ?`).all(req.auth!.companyId) as Array<{
        id: number;
        employee_code: string;
        full_name: string;
      }>;
      const byCode = new Map(employees.map((e) => [e.employee_code.toLowerCase(), e]));
      const byName = new Map(employees.map((e) => [e.full_name.toLowerCase(), e]));

      const issues: Array<{ rowNumber: number; severity: 'error' | 'warning'; message: string; raw: Record<string, string> }> = [];
      const seenInFile = new Set<string>();
      let validCount = 0;
      let duplicateCount = 0;

      for (let idx = 0; idx < sheet.rows.length; idx++) { const row = sheet.rows[idx];
        const rowNum = idx + 2;
        const codeVal = mapping.employeeCode ? (row[mapping.employeeCode] || '').trim() : '';
        const nameVal = mapping.employeeName ? (row[mapping.employeeName] || '').trim() : '';
        const emp =
          (codeVal ? byCode.get(codeVal.toLowerCase()) : undefined) ||
          (nameVal ? byName.get(nameVal.toLowerCase()) : undefined);

        if (!emp) {
          issues.push({
            rowNumber: rowNum,
            severity: 'error',
            message: `Missing or unmatched employee (${codeVal || nameVal || 'empty'})`,
            raw: row,
          });
          continue;
        }

        const dateStr = normalizeDateStr(row[mapping.date] || '');
        if (!dateStr) {
          issues.push({
            rowNumber: rowNum,
            severity: 'error',
            message: `Invalid or missing date "${row[mapping.date] || ''}"`,
            raw: row,
          });
          continue;
        }

        const key = `${emp.id}:${dateStr}`;
        if (seenInFile.has(key)) {
          duplicateCount++;
          issues.push({
            rowNumber: rowNum,
            severity: 'warning',
            message: `Duplicate row in file for ${emp.employee_code} on ${dateStr}`,
            raw: row,
          });
          continue;
        }
        seenInFile.add(key);

        const existingAtt = await db
        .prepare(`SELECT id FROM attendance_records WHERE company_id = ? AND employee_id = ? AND attendance_date = ?`)
          .get(req.auth!.companyId, emp.id, dateStr);
        if (existingAtt) {
          duplicateCount++;
          issues.push({
            rowNumber: rowNum,
            severity: 'warning',
            message: `Existing attendance record found for ${emp.employee_code} on ${dateStr} (conflict)`,
            raw: row,
          });
        }

        const cIn = mapping.clockIn ? normalizeTimeStr(row[mapping.clockIn] || '') : null;
        const tHrs = mapping.totalHours ? parseFloat(row[mapping.totalHours] || '') : NaN;
        if (!cIn && Number.isNaN(tHrs)) {
          issues.push({
            rowNumber: rowNum,
            severity: 'error',
            message: 'Missing both Clock In time and Total Hours',
            raw: row,
          });
          continue;
        }
        validCount++;
      }

      await withTransaction(db, async (db) => {
        await db.prepare(`UPDATE timesheet_imports SET column_mapping_json = ? WHERE id = ? AND company_id = ?`).run(
          JSON.stringify(mapping),
          importId,
          req.auth!.companyId
        );
        await db.prepare(`DELETE FROM timesheet_import_errors WHERE import_id = ? AND company_id = ?`).run(importId, req.auth!.companyId);
        const insErr = await db.prepare(
          `INSERT INTO timesheet_import_errors (company_id, import_id, row_number, severity, message, raw_row_json) VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (const iss of issues) {
          await insErr.run(req.auth!.companyId, importId, iss.rowNumber, iss.severity, iss.message, JSON.stringify(iss.raw));
        }
      });

      res.json({
        importId,
        totalRows: sheet.rows.length,
        validCount,
        duplicateCount,
        errorCount: issues.filter((i) => i.severity === 'error').length,
        warningCount: issues.filter((i) => i.severity === 'warning').length,
        issues,
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 19-23: Confirm & execute import with conflict protection
  router.post('/:importId/confirm', requireAuth, requireAdmin, requirePermission('timesheets', 'import'), async (req, res, next) => {
    try {
      const importId = Number(req.params.importId);
      const { conflictMode } = z
        .object({ conflictMode: z.enum(['skip', 'update', 'merge']).default('skip') })
        .parse(req.body);

      const imp = await db.prepare(`SELECT * FROM timesheet_imports WHERE id = ? AND company_id = ?`).get(importId, req.auth!.companyId) as
        | { id: number; stored_path: string; file_type: string; column_mapping_json: string; status: string }
        | undefined;
      if (!imp) {
        res.status(404).json({ error: 'Import not found' });
        return;
      }
      if (imp.status === 'completed') {
        res.status(409).json({ error: 'This file import has already been executed' });
        return;
      }

      const mapping = JSON.parse(imp.column_mapping_json || '{}') as Record<string, string>;
      const sheet = await readStoredSpreadsheet(config.storageDir, imp.stored_path, `.${imp.file_type}`);
      const tz = await getCompanyTimezone(db, req.auth!.companyId);
      const now = nowIso();

      const employees = await db.prepare(`SELECT id, employee_code, full_name FROM employees WHERE company_id = ?`).all(req.auth!.companyId) as Array<{
        id: number;
        employee_code: string;
        full_name: string;
      }>;
      const byCode = new Map(employees.map((e) => [e.employee_code.toLowerCase(), e]));
      const byName = new Map(employees.map((e) => [e.full_name.toLowerCase(), e]));

      let importedRows = 0;
      let skippedRows = 0;
      let updatedRows = 0;
      let errorRows = 0;
      const seenInFile = new Set<string>();

      await withTransaction(db, async (db) => {
        for (const row of sheet.rows) {
          const codeVal = mapping.employeeCode ? (row[mapping.employeeCode] || '').trim() : '';
          const nameVal = mapping.employeeName ? (row[mapping.employeeName] || '').trim() : '';
          const emp =
            (codeVal ? byCode.get(codeVal.toLowerCase()) : undefined) ||
            (nameVal ? byName.get(nameVal.toLowerCase()) : undefined);
          const dateStr = mapping.date ? normalizeDateStr(row[mapping.date] || '') : null;

          if (!emp || !dateStr) {
            errorRows++;
            continue;
          }

          const fileKey = `${emp.id}:${dateStr}`;
          if (seenInFile.has(fileKey)) {
            skippedRows++;
            continue;
          }
          seenInFile.add(fileKey);

          const cInTime = mapping.clockIn ? normalizeTimeStr(row[mapping.clockIn] || '') : null;
          const cOutTime = mapping.clockOut ? normalizeTimeStr(row[mapping.clockOut] || '') : null;
          const breakMins = mapping.breakMinutes ? Math.max(0, parseInt(row[mapping.breakMinutes] || '0', 10) || 0) : 0;
          const totalHoursVal = mapping.totalHours ? parseFloat(row[mapping.totalHours] || '') : NaN;

          if (!cInTime && Number.isNaN(totalHoursVal)) {
            errorRows++;
            continue;
          }

          const clockInIso = cInTime ? parseLocalDateTimeToUtcIso(dateStr, `${cInTime}:00`, tz) : null;
          const clockOutIso = cOutTime ? parseLocalDateTimeToUtcIso(dateStr, `${cOutTime}:00`, tz) : null;
          const netWorkMins =
            !Number.isNaN(totalHoursVal)
              ? Math.round(totalHoursVal * 60)
              : clockInIso && clockOutIso
                ? Math.max(0, diffMinutes(clockInIso, clockOutIso) - breakMins)
                : 0;

          const existing = await db
        .prepare(`SELECT * FROM attendance_records WHERE company_id = ? AND employee_id = ? AND attendance_date = ?`)
            .get(req.auth!.companyId, emp.id, dateStr) as { id: number; clock_in_at: string | null; clock_out_at: string | null } | undefined;

          if (existing) {
            if (conflictMode === 'skip') {
              skippedRows++;
              continue;
            }
            if (conflictMode === 'merge') {
              await db.prepare(
                `UPDATE attendance_records
                 SET clock_in_at = COALESCE(clock_in_at, ?),
                     clock_out_at = COALESCE(clock_out_at, ?),
                     total_break_minutes = CASE WHEN total_break_minutes = 0 THEN ? ELSE total_break_minutes END,
                     total_work_minutes = CASE WHEN total_work_minutes = 0 THEN ? ELSE total_work_minutes END,
                     updated_at = ?
                 WHERE id = ? AND company_id = ?`
              ).run(clockInIso, clockOutIso, breakMins, netWorkMins, now, existing.id, req.auth!.companyId);
              updatedRows++;
              continue;
            }
            if (conflictMode === 'update') {
              await db.prepare(
                `UPDATE attendance_records
                 SET clock_in_at = ?, clock_out_at = ?, total_break_minutes = ?, total_work_minutes = ?,
                     status = ?, record_source = 'timesheet_import', updated_at = ?
                 WHERE id = ? AND company_id = ?`
              ).run(
                clockInIso,
                clockOutIso,
                breakMins,
                netWorkMins,
                clockOutIso ? 'clocked_out' : 'incomplete',
                now,
                existing.id,
                req.auth!.companyId
              );
              updatedRows++;
              continue;
            }
          }

          await db.prepare(
            `INSERT INTO attendance_records (
              company_id, employee_id, attendance_date, clock_in_at, clock_out_at, status,
              total_work_minutes, total_break_minutes, timezone, record_source, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'timesheet_import', ?, ?, ?)`
          ).run(
            req.auth!.companyId,
            emp.id,
            dateStr,
            clockInIso,
            clockOutIso,
            clockOutIso || !Number.isNaN(totalHoursVal) ? 'clocked_out' : 'incomplete',
            netWorkMins,
            breakMins,
            tz,
            `Imported via timesheet #${importId}`,
            now,
            now
          );
          importedRows++;
        }

        await db.prepare(
          `UPDATE timesheet_imports
           SET imported_rows = ?, skipped_rows = ?, updated_rows = ?, error_rows = ?, conflict_mode = ?, status = 'completed'
           WHERE id = ? AND company_id = ?`
        ).run(importedRows, skippedRows, updatedRows, errorRows, conflictMode, importId, req.auth!.companyId);

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'TIMESHEET_IMPORT_COMPLETED',
          entityType: 'timesheet_import',
          entityId: importId,
          details: `Imported ${importedRows}, updated ${updatedRows}, skipped ${skippedRows}, errors ${errorRows}`,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true, importedRows, updatedRows, skippedRows, errorRows });
    } catch (err) {
      next(err);
    }
  });

  // View errors & monthly summary
  router.get('/:importId', requireAuth, requireAdmin, requirePermission('timesheets', 'view'), async (req, res) => {
    const importId = Number(req.params.importId);
    const imp = await db.prepare(`SELECT * FROM timesheet_imports WHERE id = ? AND company_id = ?`).get(importId, req.auth!.companyId);
    if (!imp) {
      res.status(404).json({ error: 'Import not found' });
      return;
    }
    const errors = await db.prepare(`SELECT * FROM timesheet_import_errors WHERE import_id = ? AND company_id = ?`).all(importId, req.auth!.companyId);
    res.json({ importRecord: imp, errors });
  });

  router.get('/:importId/download', requireAuth, requireAdmin, requirePermission('timesheets', 'download'), async (req, res) => {
    const importId = Number(req.params.importId);
    const imp = await db.prepare(`SELECT filename, stored_path, file_type FROM timesheet_imports WHERE id = ? AND company_id = ?`).get(importId, req.auth!.companyId) as
      | { filename: string; stored_path: string; file_type: string }
      | undefined;
    if (!imp) {
      res.status(404).json({ error: 'Import not found' });
      return;
    }
    sendPrivateFile(req, res, config.storageDir, imp.stored_path, imp.filename, 'application/octet-stream');
  });

  return router;
}
