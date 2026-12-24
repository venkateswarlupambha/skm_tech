import crypto from 'node:crypto';
import { DB, withTransaction } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { hashPassword } from '../utils/crypto.js';
import { recordAudit } from './auditService.js';
import { checkEmployeeCapacity, planLimitError } from './companyService.js';

/**
 * Historical employee CSV import with a dry-run preview.
 * Accepts UK dates (DD/MM/YYYY) or ISO (YYYY-MM-DD), backdated start/end
 * dates (last year, 3+ years ago — no restriction), terminated/archived
 * historical staff, and flexible header names. Invalid rows are reported
 * row-by-row and skipped on commit (or the whole import can be rejected).
 */

export const IMPORT_TEMPLATE_HEADERS = [
  'full_name', 'email', 'employee_code', 'phone', 'department', 'job_title',
  'manager_email', 'employment_type', 'employment_status', 'start_date', 'end_date',
  'probation_end_date', 'address', 'emergency_contact_name', 'emergency_contact_phone',
  'ni_number', 'right_to_work_status', 'visa_type', 'visa_expiry_date', 'passport_expiry_date',
];

export const IMPORT_TEMPLATE_CSV =
  IMPORT_TEMPLATE_HEADERS.join(',') + '\n' +
  'Jane Smith,jane.smith@example.co.uk,SKM-0101,07123456789,Operations,Care Assistant,,full_time,active,01/04/2023,,30/06/2023,"1 High Street, London",John Smith,07987654321,,Verified,,,\n' +
  'Old Employee,old.employee@example.co.uk,SKM-0042,,Engineering,Technician,,full_time,terminated,15/01/2021,31/03/2024,,,,,,,,,\n';

const HEADER_ALIASES: Record<string, string> = {
  full_name: 'full_name', fullname: 'full_name', name: 'full_name', employee_name: 'full_name',
  email: 'email', email_address: 'email', work_email: 'email',
  employee_code: 'employee_code', code: 'employee_code', employee_id: 'employee_code', staff_id: 'employee_code',
  phone: 'phone', mobile: 'phone', telephone: 'phone',
  department: 'department', dept: 'department', department_name: 'department', department_code: 'department',
  job_title: 'job_title', title: 'job_title', role: 'job_title', position: 'job_title',
  manager_email: 'manager_email', manager: 'manager_email',
  employment_type: 'employment_type', type: 'employment_type',
  employment_status: 'employment_status', status: 'employment_status',
  start_date: 'start_date', joining_date: 'start_date', date_of_joining: 'start_date', hire_date: 'start_date',
  end_date: 'end_date', leaving_date: 'end_date', termination_date: 'end_date',
  probation_end_date: 'probation_end_date', probation_end: 'probation_end_date',
  address: 'address',
  emergency_contact_name: 'emergency_contact_name',
  emergency_contact_phone: 'emergency_contact_phone',
  ni_number: 'ni_number', national_insurance_number: 'ni_number',
  right_to_work_status: 'right_to_work_status', rtw_status: 'right_to_work_status',
  visa_type: 'visa_type', visa_expiry_date: 'visa_expiry_date', visa_expiry: 'visa_expiry_date',
  passport_expiry_date: 'passport_expiry_date', passport_expiry: 'passport_expiry_date',
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Parse YYYY-MM-DD or UK DD/MM/YYYY (also DD-MM-YYYY). Returns ISO or null. */
export function parseUkDate(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const d = new Date(`${v}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
  }
  return null;
}

export interface ImportRowPreview {
  rowNumber: number;
  fullName: string;
  email: string;
  employeeCode: string;
  startDate: string;
  status: 'valid' | 'error';
  errors: string[];
  warnings: string[];
  data: Record<string, string>;
}

export interface ImportPreview {
  totalRows: number;
  validRows: number;
  errorRows: number;
  rows: ImportRowPreview[];
  unknownHeaders: string[];
  missingHeaders: string[];
}

const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'temporary'];
const EMPLOYMENT_STATUSES = ['active', 'inactive', 'suspended', 'terminated', 'archived'];

function normaliseEnum(value: string, allowed: string[], fallback: string): string | null {
  const v = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!v) return fallback;
  return allowed.includes(v) ? v : null;
}

export async function previewEmployeeImport(db: DB, csvText: string, companyId?: number | null): Promise<ImportPreview> {
  const cid = companyId ?? (await db.prepare(`SELECT id FROM companies ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined)?.id ?? 0;
  const table = parseCsv(csvText);
  if (table.length < 2) {
    return { totalRows: 0, validRows: 0, errorRows: 0, rows: [], unknownHeaders: [], missingHeaders: ['full_name', 'email', 'start_date'] };
  }
  const rawHeaders = table[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const headers = rawHeaders.map((h) => HEADER_ALIASES[h] || '');
  const unknownHeaders = rawHeaders.filter((h, i) => h && !headers[i]);
  const missingHeaders = ['full_name', 'email', 'start_date'].filter((h) => !headers.includes(h));

  const departments = await db.prepare(`SELECT id, name, code FROM departments WHERE company_id = ?`).all(cid) as Array<{ id: number; name: string; code: string }>;
  const deptByKey = new Map<string, number>();
  for (const d of departments) { deptByKey.set(d.name.toLowerCase(), d.id); deptByKey.set(d.code.toLowerCase(), d.id); }

  const existing = await db.prepare(`SELECT email, employee_code FROM employees WHERE company_id = ?`).all(cid) as Array<{ email: string; employee_code: string }>;
  const existingEmails = new Set(existing.map((e) => e.email.toLowerCase()));
  const existingCodes = new Set(existing.map((e) => e.employee_code.toLowerCase()));
  const existingUsers = await db.prepare(`SELECT email FROM users`).all() as Array<{ email: string }>;
  const existingUserEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));

  const seenEmails = new Set<string>();
  const seenCodes = new Set<string>();
  const rows: ImportRowPreview[] = [];

  for (let i = 1; i < table.length; i++) {
    const cells = table[i];
    const data: Record<string, string> = {};
    headers.forEach((h, idx) => { if (h) data[h] = (cells[idx] || '').trim(); });
    const errors: string[] = [];
    const warnings: string[] = [];

    const fullName = data.full_name || '';
    const email = (data.email || '').toLowerCase();
    if (fullName.length < 2) errors.push('full_name is required (at least 2 characters)');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`email "${data.email || ''}" is not a valid email address`);
    if (email && existingEmails.has(email)) errors.push(`email ${email} already exists for an employee`);
    if (email && seenEmails.has(email)) errors.push(`email ${email} appears more than once in this file`);
    if (email) seenEmails.add(email);

    const code = data.employee_code || '';
    if (code && existingCodes.has(code.toLowerCase())) errors.push(`employee_code ${code} already exists`);
    if (code && seenCodes.has(code.toLowerCase())) errors.push(`employee_code ${code} appears more than once in this file`);
    if (code) seenCodes.add(code.toLowerCase());
    if (!code) warnings.push('No employee_code — one will be generated automatically');

    const startDate = data.start_date ? parseUkDate(data.start_date) : null;
    if (!data.start_date) errors.push('start_date is required');
    else if (!startDate) errors.push(`start_date "${data.start_date}" is not a valid date (use DD/MM/YYYY or YYYY-MM-DD)`);

    const endDate = data.end_date ? parseUkDate(data.end_date) : null;
    if (data.end_date && !endDate) errors.push(`end_date "${data.end_date}" is not a valid date`);
    if (startDate && endDate && endDate < startDate) errors.push('end_date is before start_date');

    for (const f of ['probation_end_date', 'visa_expiry_date', 'passport_expiry_date'] as const) {
      if (data[f] && !parseUkDate(data[f])) errors.push(`${f} "${data[f]}" is not a valid date`);
    }

    const empType = normaliseEnum(data.employment_type || '', EMPLOYMENT_TYPES, 'full_time');
    if (!empType) errors.push(`employment_type "${data.employment_type}" must be one of: ${EMPLOYMENT_TYPES.join(', ')}`);
    const empStatus = normaliseEnum(data.employment_status || '', EMPLOYMENT_STATUSES, endDate ? 'terminated' : 'active');
    if (!empStatus) errors.push(`employment_status "${data.employment_status}" must be one of: ${EMPLOYMENT_STATUSES.join(', ')}`);
    if (endDate && empStatus === 'active') warnings.push('Has an end_date but status is active — check this is intended');
    if (!endDate && (empStatus === 'terminated' || empStatus === 'archived')) warnings.push('Historical leaver without an end_date');

    if (data.department && !deptByKey.has(data.department.toLowerCase())) {
      errors.push(`department "${data.department}" does not exist — create it in Settings first, or fix the name/code`);
    }
    if (data.manager_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.manager_email)) {
      errors.push(`manager_email "${data.manager_email}" is not a valid email address`);
    }

    rows.push({
      rowNumber: i + 1,
      fullName, email, employeeCode: code,
      startDate: startDate || data.start_date || '',
      status: errors.length ? 'error' : 'valid',
      errors, warnings,
      data: {
        ...data, email,
        start_date: startDate || '', end_date: endDate || '',
        probation_end_date: data.probation_end_date ? parseUkDate(data.probation_end_date) || '' : '',
        visa_expiry_date: data.visa_expiry_date ? parseUkDate(data.visa_expiry_date) || '' : '',
        passport_expiry_date: data.passport_expiry_date ? parseUkDate(data.passport_expiry_date) || '' : '',
        employment_type: empType || 'full_time',
        employment_status: empStatus || 'active',
        department_id: data.department ? String(deptByKey.get(data.department.toLowerCase()) || '') : '',
        has_user_account: email && existingUserEmails.has(email) ? 'yes' : '',
      },
    });
  }

  return {
    totalRows: rows.length,
    validRows: rows.filter((r) => r.status === 'valid').length,
    errorRows: rows.filter((r) => r.status === 'error').length,
    rows, unknownHeaders, missingHeaders,
  };
}

export interface ImportCommitResult {
  imported: number;
  skipped: number;
  errorRows: number;
  createdAccounts: number;
  employees: Array<{ id: number; employeeCode: string; fullName: string; email: string; username: string | null }>;
  preview: ImportPreview;
}

/**
 * Commit a previewed import. Re-validates from the CSV (never trusts the
 * client preview). Valid rows are imported in one transaction; each gets a
 * backdated "hired" employment-history event (and "terminated" for leavers).
 * Login accounts are only created when requested, with an unusable random
 * password — the employee sets their own via the secure invite link.
 */
export async function commitEmployeeImport(
  db: DB,
  opts: { csvText: string; filename?: string; createAccounts: boolean; rejectOnAnyError: boolean; actorUserId: number; companyId?: number | null; ipAddress?: string }
): Promise<ImportCommitResult> {
  const cid = opts.companyId ?? (await db.prepare(`SELECT id FROM companies ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined)?.id ?? 0;
  const preview = await previewEmployeeImport(db, opts.csvText, cid);
  if (preview.missingHeaders.length) {
    throw Object.assign(new Error(`CSV is missing required column(s): ${preview.missingHeaders.join(', ')}`), { status: 400 });
  }
  if (opts.rejectOnAnyError && preview.errorRows > 0) {
    throw Object.assign(new Error(`Import stopped: ${preview.errorRows} row(s) have errors. Fix them or import valid rows only.`), { status: 400, preview });
  }
  const valid = preview.rows.filter((r) => r.status === 'valid');
  const capacity = await checkEmployeeCapacity(db, cid, valid.filter((r) => r.data.employment_status !== 'archived').length);
  if (!capacity.ok) {
    throw Object.assign(new Error(planLimitError(capacity)), { status: 403, preview });
  }
  const now = nowIso();
  const created: ImportCommitResult['employees'] = [];
  let createdAccounts = 0;

  await withTransaction(db, async (tx) => {
    const role = await tx.prepare(`SELECT id FROM roles WHERE name = 'employee'`).get() as { id: number } | undefined;
    let seq = (await tx.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM employees`).get() as { n: number }).n;
    const emailToId = new Map<string, number>();
    const existingEmps = await tx.prepare(`SELECT id, email FROM employees WHERE company_id = ?`).all(cid) as Array<{ id: number; email: string }>;
    for (const e of existingEmps) emailToId.set(e.email.toLowerCase(), e.id);

    for (const row of valid) {
      const d = row.data;
      let userId: number | null = null;
      let username: string | null = null;
      if (opts.createAccounts && role && d.employment_status === 'active' && !d.has_user_account) {
        username = d.email.split('@')[0].replace(/[^a-z0-9._-]/gi, '').toLowerCase() || `employee${seq}`;
        const clash = await tx.prepare(`SELECT id FROM users WHERE username = ?`).get(username);
        if (clash) username = `${username}${seq}`;
        const uRes = await tx.prepare(
          `INSERT INTO users (company_id, username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', TRUE, ?, ?)`
        ).run(cid, username, d.email, hashPassword(crypto.randomBytes(32).toString('hex')), role.id, now, now);
        userId = Number(uRes.lastInsertRowid);
        createdAccounts++;
      }
      const empCode = d.employee_code || `SKM-${String(seq).padStart(4, '0')}`;
      seq++;
      const eRes = await tx.prepare(
        `INSERT INTO employees (
          company_id, user_id, employee_code, full_name, email, phone, address,
          emergency_contact_name, emergency_contact_phone, ni_number,
          right_to_work_status, visa_type, visa_expiry_date, passport_expiry_date,
          department_id, job_title, employment_type, employment_status,
          start_date, end_date, probation_end_date, onboarding_status, admin_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cid, userId, empCode, d.full_name, d.email, d.phone || '', d.address || '',
        d.emergency_contact_name || '', d.emergency_contact_phone || '', d.ni_number || '',
        d.right_to_work_status || '', d.visa_type || '', d.visa_expiry_date || null, d.passport_expiry_date || null,
        d.department_id ? Number(d.department_id) : null, d.job_title || '', d.employment_type, d.employment_status,
        d.start_date, d.end_date || null, d.probation_end_date || null,
        d.employment_status === 'active' ? 'pending' : 'completed',
        'Imported from historical CSV import', now, now
      );
      const empId = Number(eRes.lastInsertRowid);
      emailToId.set(d.email, empId);
      created.push({ id: empId, employeeCode: empCode, fullName: d.full_name, email: d.email, username });

      if (d.employment_status === 'active') {
        const templates = await tx.prepare(
          `SELECT * FROM onboarding_checklist_templates WHERE company_id = ? AND is_active = TRUE ORDER BY sort_order ASC, id ASC`
        ).all(cid) as Array<{ id: number; title: string; description: string; is_required: boolean; sort_order: number }>;
        for (const tpl of templates) {
          await tx.prepare(
            `INSERT INTO employee_onboarding_items (company_id, employee_id, template_id, title, description, is_required, is_completed, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
          ).run(cid, empId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
        }
      }
      await tx.prepare(
        `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, actor_user_id, created_at)
         VALUES (?, ?, 'hired', ?, ?, ?, ?)`
      ).run(cid, empId, d.start_date, `Hired as ${d.job_title || 'Employee'} (${empCode}) — historical import`, opts.actorUserId, now);
      if (d.end_date && (d.employment_status === 'terminated' || d.employment_status === 'archived')) {
        await tx.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(cid, empId, d.employment_status === 'archived' ? 'archived' : 'terminated', d.end_date,
          `Employment ended — historical import`, opts.actorUserId, now);
      }
    }

    // Second pass: manager links (manager may be in the same file).
    for (const row of valid) {
      const managerEmail = (row.data.manager_email || '').toLowerCase();
      if (!managerEmail) continue;
      const managerId = emailToId.get(managerEmail);
      const empId = emailToId.get(row.data.email);
      if (managerId && empId && managerId !== empId) {
        await tx.prepare(`UPDATE employees SET manager_employee_id = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(managerId, now, empId, cid);
      }
    }

    await tx.prepare(
      `INSERT INTO employee_import_runs (company_id, filename, total_rows, imported_rows, skipped_rows, error_rows, create_accounts, report_json, imported_by_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cid, opts.filename || 'pasted.csv', preview.totalRows, created.length,
      preview.errorRows, preview.errorRows, opts.createAccounts,
      JSON.stringify({ errors: preview.rows.filter((r) => r.errors.length).map((r) => ({ row: r.rowNumber, email: r.email, errors: r.errors })) }),
      opts.actorUserId, now
    );
    await recordAudit(tx, {
      companyId: cid,
      actorUserId: opts.actorUserId, action: 'EMPLOYEES_IMPORTED', entityType: 'employee_import',
      details: `Historical CSV import: ${created.length} imported, ${preview.errorRows} error row(s) skipped, ${createdAccounts} login account(s) created (invite link needed to set password)`,
      ipAddress: opts.ipAddress || '',
    });
  });

  return {
    imported: created.length,
    skipped: preview.errorRows,
    errorRows: preview.errorRows,
    createdAccounts,
    employees: created,
    preview,
  };
}
