import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { isValidTimezone, nowIso } from '../config/timezone.js';
import {
  getManagedEmployeeScope,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import { getAllSettings, updateSettings } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  sendPrivateFile,
} from '../storage/fileStorage.js';
import { findDueReminders, normaliseLeadDays, REMINDER_LEAD_DAY_OPTIONS } from '../services/reminderService.js';
import { getReminderStatus, runRemindersNow } from '../services/reminderScheduler.js';
import { runWithRlsBypass } from '../db/tenantContext.js';
import { FEATURE_KEYS, normaliseFeatureToggles } from '../services/featureService.js';

export function createAdminRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadLogo = createUploadMiddleware(config.storageDir, 'company', 5 * 1024 * 1024);

  // Public branding/settings needed before/after login (no sensitive data!)
  // Public branding: scoped to the caller's company when signed in, else the
  // default company — never another tenant's branding.
  router.get('/public-settings', async (req, res) => {
    const s = req.auth
      ? await getAllSettings(db, req.auth.companyId)
      : await runWithRlsBypass('public branding (signed out, default company only)', () => getAllSettings(db, undefined));
    res.json({
      companyName: s.company_name,
      hasLogo: Boolean(s.company_logo_path),
      brandColor: typeof s.brand_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.brand_color) ? s.brand_color : '#2563eb',
      companyEmail: s.company_email || '',
      companyPhone: s.company_phone || '',
      companyWebsite: s.company_website || '',
      country: s.country || 'United Kingdom',
      currency: s.currency || 'GBP',
      timezone: s.timezone,
      dateFormat: s.date_format,
      timeFormat: s.time_format,
      weekStartDay: s.week_start_day,
      calendarMinYear: s.calendar_min_year,
      calendarMaxYear: s.calendar_max_year,
      features: normaliseFeatureToggles(s.feature_toggles),
    });
  });

  router.get('/logo', async (req, res) => {
    const s = req.auth
      ? await getAllSettings(db, req.auth.companyId)
      : await runWithRlsBypass('public logo (signed out, default company only)', () => getAllSettings(db, undefined));
    const logoPath = String(s.company_logo_path || '');
    if (!logoPath) {
      res.status(404).json({ error: 'No logo configured' });
      return;
    }
    sendPrivateFile(req, res, config.storageDir, logoPath, 'company-logo', 'image/png', true);
  });


  // Approvals Centre: everything waiting on an admin/manager in one place —
  // leave, document verification, attendance corrections, shift swaps,
  // support, overdue tasks, onboarding, and UK right-to-work/visa/passport
  // expiries in the next 90 days.
  router.get('/approvals', requireAuth, requireAdmin, async (req, res) => {
    const scope = await getManagedEmployeeScope(db, req.auth!);
    const cid = req.auth!.companyId;
    const inScope = (col: string) => (scope ? `AND ${col} IN (${scope.length ? scope.join(',') : -1})` : '');
    const today = new Date().toISOString().slice(0, 10);
    const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const in7 = new Date(Date.now() + 7 * 86400000).toISOString();
    const [leave, documents, corrections, swaps, support, overdueTasks, onboarding, expiries, probation, interviews] = await Promise.all([
      db.prepare(
        `SELECT lr.id, lr.start_date, lr.end_date, lr.total_days, lr.reason, lr.created_at,
                e.id AS employee_id, e.full_name AS employee_name, e.employee_code, lt.name AS leave_type
         FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.company_id = ? AND lr.status = 'pending' ${inScope('lr.employee_id')} ORDER BY lr.start_date ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT d.id, d.title, d.verification_status, d.expiry_date, d.created_at,
                e.id AS employee_id, e.full_name AS employee_name, e.employee_code, dc.name AS category_name
         FROM documents d LEFT JOIN employees e ON e.id = d.owner_employee_id
         LEFT JOIN document_categories dc ON dc.id = d.category_id
         WHERE d.company_id = ? AND d.verification_status IN ('submitted','pending_review','requires_info')
         ${scope ? `AND d.owner_employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
         ORDER BY d.created_at ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT ac.id, ac.attendance_date, ac.reason, ac.created_at,
                e.id AS employee_id, e.full_name AS employee_name, e.employee_code
         FROM attendance_corrections ac JOIN employees e ON e.id = ac.employee_id
         WHERE ac.company_id = ? AND ac.status = 'pending' ${inScope('ac.employee_id')} ORDER BY ac.attendance_date ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT ss.id, ss.reason, ss.created_at, e.id AS employee_id,
                e.full_name AS employee_name, e.employee_code, t.full_name AS target_name
         FROM shift_swaps ss JOIN employees e ON e.id = ss.requester_employee_id
         LEFT JOIN employees t ON t.id = ss.target_employee_id
         WHERE ss.company_id = ? AND ss.status = 'pending' ${inScope('ss.requester_employee_id')} ORDER BY ss.created_at ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT st.id, st.ticket_number, st.subject, st.category, st.priority, st.status, st.created_at,
                e.id AS employee_id, e.full_name AS employee_name, e.employee_code
         FROM support_tickets st JOIN employees e ON e.id = st.employee_id
         WHERE st.company_id = ? AND st.status IN ('open','waiting_for_admin') ${inScope('st.employee_id')}
         ORDER BY st.created_at ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT DISTINCT t.id, t.title, t.priority, t.status, t.due_date,
                e.id AS employee_id, e.full_name AS employee_name
         FROM tasks t LEFT JOIN task_assignments ta ON ta.task_id = t.id
         LEFT JOIN employees e ON e.id = ta.employee_id
         WHERE t.company_id = ? AND t.due_date IS NOT NULL AND t.due_date < ? AND t.status NOT IN ('completed','cancelled')
         ${scope ? `AND ta.employee_id IN (${scope.length ? scope.join(',') : -1})` : ''}
         ORDER BY t.due_date ASC LIMIT 100`
      ).all(cid, today),
      db.prepare(
        `SELECT e.id AS employee_id, e.full_name AS employee_name, e.employee_code, e.start_date,
                e.onboarding_status,
                (SELECT COUNT(*) FROM employee_onboarding_items o WHERE o.employee_id = e.id AND o.is_completed = FALSE AND o.is_required = TRUE) AS pending_items
         FROM employees e
         WHERE e.company_id = ? AND e.employment_status = 'active' AND e.onboarding_status != 'completed' ${inScope('e.id')}
         ORDER BY e.start_date ASC LIMIT 100`
      ).all(cid),
      db.prepare(
        `SELECT id AS employee_id, full_name AS employee_name, employee_code,
                right_to_work_status, visa_type, visa_expiry_date, passport_expiry_date
         FROM employees
         WHERE company_id = ? AND employment_status = 'active' ${inScope('id')}
           AND ((visa_expiry_date IS NOT NULL AND visa_expiry_date <= ?)
             OR (passport_expiry_date IS NOT NULL AND passport_expiry_date <= ?))
         ORDER BY COALESCE(visa_expiry_date, passport_expiry_date) ASC LIMIT 100`
      ).all(cid, in90, in90),
      db.prepare(
        `SELECT id AS employee_id, full_name AS employee_name, employee_code, start_date, probation_end_date
         FROM employees
         WHERE company_id = ? AND employment_status = 'active' AND probation_end_date IS NOT NULL AND probation_end_date <= ? ${inScope('id')}
         ORDER BY probation_end_date ASC LIMIT 100`
      ).all(cid, in30),
      db.prepare(
        `SELECT i.id, i.title, i.interview_type, i.scheduled_at, i.interviewers,
                c.id AS candidate_id, c.full_name AS employee_name, c.job_title, c.department_id
         FROM candidate_interviews i JOIN candidates c ON c.id = i.candidate_id
         WHERE i.company_id = ? AND i.status = 'scheduled' AND i.scheduled_at <= ?
         ${scope ? `AND c.department_id = ${req.auth!.departmentId ?? -1}` : ''}
         ORDER BY i.scheduled_at ASC LIMIT 100`
      ).all(cid, in7),
    ]);

    const counts = {
      leave: (leave as unknown[]).length,
      documents: (documents as unknown[]).length,
      corrections: (corrections as unknown[]).length,
      swaps: (swaps as unknown[]).length,
      support: (support as unknown[]).length,
      overdueTasks: (overdueTasks as unknown[]).length,
      onboarding: (onboarding as unknown[]).length,
      expiries: (expiries as unknown[]).length,
      probation: (probation as unknown[]).length,
      interviews: (interviews as unknown[]).length,
    };
    res.json({
      counts,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
      items: { leave, documents, corrections, swaps, support, overdueTasks, onboarding, expiries, probation, interviews },
    });
  });

  // Compliance reminders (RTW/visa/passport/probation/document expiry +
  // upcoming interviews): preview what is due, automatic daily status
  // (last/next run), and a manual run (deduplicated per window).
  router.get('/reminders', requireAuth, requireStrictAdmin, async (req, res) => {
    const status = await getReminderStatus(db, config, req.auth!.companyId);
    const due = await findDueReminders(db, undefined, req.auth!.companyId, status.leadDays);
    res.json({ due, pending: due.filter((r) => !r.alreadySent).length, status });
  });

  router.post('/reminders/run', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      res.json(await runRemindersNow(db, config, req.auth!.userId, req.auth!.companyId));
    } catch (err) { next(err); }
  });

  // Audit Logs (Admin/Super Admin ONLY; never accessible to ordinary employees)
  router.get('/audit-logs', requireAuth, requireStrictAdmin, requirePermission('audit_logs', 'view'), async (req, res) => {
    const { action, entityType, search, startDate, endDate } = req.query;
    const conditions = ['company_id = ?'];
    const params: (string | number)[] = [req.auth!.companyId];

    if (action && typeof action === 'string' && action !== 'all') {
      conditions.push('action = ?');
      params.push(action);
    }
    if (entityType && typeof entityType === 'string' && entityType !== 'all') {
      conditions.push('entity_type = ?');
      params.push(entityType);
    }
    if (startDate && typeof startDate === 'string') {
      conditions.push('substr(created_at, 1, 10) >= ?');
      params.push(startDate);
    }
    if (endDate && typeof endDate === 'string') {
      conditions.push('substr(created_at, 1, 10) <= ?');
      params.push(endDate);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(actor_name LIKE ? OR action LIKE ? OR details LIKE ? OR entity_id LIKE ?)`);
      params.push(q, q, q, q);
    }

    const logs = await db
        .prepare(`SELECT * FROM audit_logs WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT 500`)
      .all(...params);
    res.json({ logs });
  });

  // Departments CRUD
  router.get('/departments', requireAuth, async (req, res) => {
    const departments = await db
        .prepare(
        `SELECT d.*, COUNT(e.id) AS employee_count
         FROM departments d
         LEFT JOIN employees e ON e.department_id = d.id AND e.company_id = d.company_id AND e.employment_status = 'active'
         WHERE d.company_id = ? AND d.is_active = TRUE
         GROUP BY d.id
         ORDER BY d.name ASC`
      )
      .all(req.auth!.companyId);
    res.json({ departments });
  });

  router.post('/departments', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          code: z.string().trim().min(2).max(20).toUpperCase(),
          description: z.string().max(400).optional().default(''),
        })
        .parse(req.body);
      const r = await db
        .prepare(`INSERT INTO departments (company_id, name, code, description, is_active, created_at) VALUES (?, ?, ?, ?, TRUE, ?)`)
        .run(req.auth!.companyId, data.name, data.code, data.description, nowIso());
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'DEPARTMENT_CREATED',
        entityType: 'department',
        entityId: Number(r.lastInsertRowid),
        details: `Created department "${data.name}" (${data.code})`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/departments/:id', requireAuth, requireStrictAdmin, async (req, res) => {
    const id = Number(req.params.id);
    await db.prepare(`UPDATE departments SET is_active = FALSE WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
    res.json({ ok: true });
  });

  // Roles & Permissions
  router.get('/roles', requireAuth, requireAdmin, async (_req, res) => {
    const roles = await db.prepare(`SELECT * FROM roles ORDER BY id ASC`).all() as Array<Record<string, unknown> & { id: number }>;
    const allPerms = await db.prepare(`SELECT * FROM permissions ORDER BY resource ASC, action ASC`).all();
    const mappings = await db.prepare(`SELECT role_id, permission_id FROM role_permissions`).all() as Array<{
      role_id: number;
      permission_id: number;
    }>;

    const hydrated = roles.map((r) => ({
      ...r,
      permissionIds: mappings.filter((m) => m.role_id === r.id).map((m) => m.permission_id),
    }));
    res.json({ roles: hydrated, permissions: allPerms });
  });

  router.put('/roles/:id/permissions', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const roleId = Number(req.params.id);
      const { permissionIds } = z.object({ permissionIds: z.array(z.number().int().positive()) }).parse(req.body);
      const role = await db.prepare(`SELECT name FROM roles WHERE id = ?`).get(roleId) as { name: string } | undefined;
      if (!role) {
        res.status(404).json({ error: 'Role not found' });
        return;
      }
      if (role.name === 'admin' || role.name === 'owner') {
        res.status(400).json({ error: 'Admin/owner role permissions cannot be changed here' });
        return;
      }

      await db.prepare(`DELETE FROM role_permissions WHERE role_id = ?`).run(roleId);
      const ins = await db.prepare(`INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?) ON CONFLICT (role_id, permission_id) DO NOTHING`);
      for (const pid of permissionIds) await ins.run(roleId, pid);

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ROLE_PERMISSIONS_UPDATED',
        entityType: 'role',
        entityId: roleId,
        details: `Updated permissions for role ${role.name} (${permissionIds.length} permissions)`,
        ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Application Settings
  router.get('/settings', requireAuth, requireStrictAdmin, requirePermission('settings', 'view'), async (req, res) => {
    res.json({ settings: await getAllSettings(db, req.auth!.companyId) });
  });

  router.put('/settings', requireAuth, requireStrictAdmin, requirePermission('settings', 'edit'), async (req, res, next) => {
    try {
      const rawBody = req.body as Record<string, unknown>;
      const ALLOWED_SETTING_KEYS = new Set([
        'company_name','brand_color','company_email','company_phone','company_address','company_website',
        'country','currency','timezone','date_format','time_format','week_start_day',
        'attendance_grace_minutes','early_departure_grace_minutes','min_rest_hours_between_shifts',
        'allow_employee_payslip_upload','allow_employee_profile_name_edit','default_annual_leave_days',
        'task_priorities','support_categories','calendar_min_year','calendar_max_year',
        'verification_require_notes_on_reject','report_default_format','session_idle_minutes',
        'max_failed_logins','lockout_minutes','require_two_factor_admins',
        'daily_reminders_enabled','reminder_lead_days','feature_toggles',
      ]);
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawBody)) {
        if (ALLOWED_SETTING_KEYS.has(k)) body[k] = v;
      }
      if (typeof body.brand_color === 'string' && !/^#[0-9a-fA-F]{6}$/.test(body.brand_color)) {
        res.status(400).json({ error: 'Brand colour must be a hex colour like #2563eb' });
        return;
      }
      if (typeof body.company_name === 'string' && (body.company_name.trim().length < 2 || body.company_name.length > 120)) {
        res.status(400).json({ error: 'Company name must be 2-120 characters' });
        return;
      }
      if (typeof body.timezone === 'string' && !isValidTimezone(body.timezone)) {
        res.status(400).json({ error: 'Invalid IANA timezone identifier' });
        return;
      }
      if (body.daily_reminders_enabled !== undefined && typeof body.daily_reminders_enabled !== 'boolean') {
        res.status(400).json({ error: 'daily_reminders_enabled must be true or false' });
        return;
      }
      if (body.feature_toggles !== undefined) {
        const ft = body.feature_toggles;
        if (!ft || typeof ft !== 'object' || Array.isArray(ft)) {
          res.status(400).json({ error: 'feature_toggles must be an object of feature name to true/false' });
          return;
        }
        for (const [k, v] of Object.entries(ft as Record<string, unknown>)) {
          if (!(FEATURE_KEYS as readonly string[]).includes(k) || typeof v !== 'boolean') {
            res.status(400).json({ error: `Invalid feature toggle: ${k}` });
            return;
          }
        }
        body.feature_toggles = normaliseFeatureToggles(ft);
      }
      if (body.reminder_lead_days !== undefined) {
        if (!(REMINDER_LEAD_DAY_OPTIONS as readonly number[]).includes(Number(body.reminder_lead_days))) {
          res.status(400).json({ error: `reminder_lead_days must be one of ${REMINDER_LEAD_DAY_OPTIONS.join(', ')}` });
          return;
        }
        body.reminder_lead_days = normaliseLeadDays(body.reminder_lead_days);
      }
      const prev = await getAllSettings(db, req.auth!.companyId);
      const updated = await updateSettings(db, body, req.auth!.userId, req.auth!.companyId);
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'SETTINGS_UPDATED',
        entityType: 'settings',
        details: `Updated settings keys: ${Object.keys(body).join(', ')}`,
        previousValue: prev,
        newValue: body,
        ipAddress: req.ip || '',
      });
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/logo', requireAuth, requireStrictAdmin, uploadLogo.single('logo'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Logo image file is required' });
        return;
      }
      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      await updateSettings(db, { company_logo_path: relPath }, req.auth!.userId, req.auth!.companyId);
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'COMPANY_LOGO_UPDATED',
        entityType: 'settings',
        details: 'Updated company logo',
        ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Database Backup
  router.post('/backup', requireAuth, requireStrictAdmin, async (_req, res, next) => {
    try {
      fs.mkdirSync(config.backupDir, { recursive: true });
      const filename = `teamware_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.sql`;
      const destPath = path.join(config.backupDir, filename);
      const tables = await db.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename`
      );
      const lines = ['-- Teamware logical backup', 'BEGIN;'];
      // Tenant-scoped backup: only the caller's company rows, secrets redacted.
      const companyId = _req.auth!.companyId;
      for (const { tablename } of tables) {
        const cols = await db.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?`,
          [tablename]
        );
        const colNames = new Set(cols.map((c) => c.column_name));
        let rows: Record<string, unknown>[];
        if (tablename === 'companies') {
          rows = await db.query<Record<string, unknown>>(`SELECT * FROM companies WHERE id = ?`, [companyId]);
        } else if (colNames.has('company_id')) {
          rows = await db.query<Record<string, unknown>>(
            `SELECT * FROM "${tablename.replace(/"/g, '""')}" WHERE company_id = ?`, [companyId]);
        } else {
          rows = await db.query<Record<string, unknown>>(`SELECT * FROM "${tablename.replace(/"/g, '""')}"`);
        }
        for (const row of rows) {
          for (const secret of ['password_hash', 'token_hash']) {
            if (secret in row) row[secret] = 'REDACTED';
          }
        }
        if (rows.length === 0) continue;
        const columns = Object.keys(rows[0]);
        const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
        const literal = (value: unknown): string => {
          if (value === null || value === undefined) return 'NULL';
          if (typeof value === 'number') return String(value);
          if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
          const text = typeof value === 'string' ? value : JSON.stringify(value);
          return `'${text.replace(/'/g, "''")}'`;
        };
        lines.push(
          `INSERT INTO ${quote(tablename)} (${columns.map(quote).join(', ')}) VALUES\n` +
            rows.map((row) => `(${columns.map((column) => literal(row[column])).join(', ')})`).join(',\n') +
            ';'
        );
      }
      lines.push('COMMIT;');
      fs.writeFileSync(destPath, lines.join('\n'));
      await recordAudit(db, {
        actorUserId: _req.auth!.userId,
        action: 'DATABASE_BACKUP_CREATED',
        entityType: 'system',
        details: `Created database backup ${filename}`,
        ipAddress: _req.ip || '',
      });
      res.json({ ok: true, filename, path: destPath });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
