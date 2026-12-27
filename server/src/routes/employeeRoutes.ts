import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { hashPassword } from '../utils/crypto.js';
import {
  canAccessEmployee,
  getManagedEmployeeScope,
  isAdminRole,
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
  requireSuperAdmin,
} from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  removeStoredFile,
  sendPrivateFile,
  storeBuffer,
} from '../storage/fileStorage.js';
import { getAllSettings, getSetting } from '../services/settingsService.js';
import { sendEmail } from '../services/mailService.js';
import { createAccountLink, revokeAccountLinks } from '../services/inviteService.js';
import { generateOfferLetterPdf } from '../services/offerLetterService.js';
import crypto from 'node:crypto';
import { checkEmployeeCapacity, planLimitError } from '../services/companyService.js';

const createEmployeeSchema = z.object({
  employeeCode: z.string().trim().min(2).max(40).optional(),
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  emergencyContactName: z.string().trim().max(150).optional().default(''),
  emergencyContactPhone: z.string().trim().max(40).optional().default(''),
  emergencyContactRelation: z.string().trim().max(80).optional().default(''),
  niNumber: z.string().trim().max(40).optional().default(''),
  shareCode: z.string().trim().max(40).optional().default(''),
  passportNumber: z.string().trim().max(60).optional().default(''),
  passportExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  rightToWorkStatus: z.string().trim().max(120).optional().default(''),
  visaType: z.string().trim().max(120).optional().default(''),
  visaExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  jobTitle: z.string().trim().max(120).optional().default(''),
  managerEmployeeId: z.number().int().positive().nullable().optional(),
  employmentType: z
    .enum(['full_time', 'part_time', 'contract', 'intern', 'temporary'])
    .default('full_time'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  onboardingStatus: z.enum(['pending', 'in_progress', 'completed', 'on_hold']).default('pending'),
  probationEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  adminNotes: z.string().max(2000).optional().default(''),
  createAccount: z.boolean().default(true),
  username: z.string().trim().min(3).max(80).optional(),
  password: z.string().min(8).max(200).optional(),
  roleName: z.enum(['admin', 'manager', 'employee']).default('employee'),
});

const updateEmployeeSchema = z.object({
  employeeCode: z.string().trim().min(2).max(40).optional(),
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(500).optional(),
  emergencyContactName: z.string().trim().max(150).optional(),
  emergencyContactPhone: z.string().trim().max(40).optional(),
  emergencyContactRelation: z.string().trim().max(80).optional(),
  niNumber: z.string().trim().max(40).optional(),
  shareCode: z.string().trim().max(40).optional(),
  passportNumber: z.string().trim().max(60).optional(),
  passportExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  rightToWorkStatus: z.string().trim().max(120).optional(),
  visaType: z.string().trim().max(120).optional(),
  visaExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  jobTitle: z.string().trim().max(120).optional(),
  managerEmployeeId: z.number().int().positive().nullable().optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern', 'temporary']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  onboardingStatus: z.enum(['pending', 'in_progress', 'completed', 'on_hold']).optional(),
  probationEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  adminNotes: z.string().max(2000).optional(),
  roleName: z.enum(['admin', 'manager', 'employee']).optional(),
});

const lifecycleSchema = z.object({
  action: z.enum(['activate', 'deactivate', 'suspend', 'terminate', 'archive', 'rehire']),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().trim().min(2).max(1000),
});

const selfProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(500).optional(),
  emergencyContactName: z.string().trim().max(150).optional(),
  emergencyContactPhone: z.string().trim().max(40).optional(),
  emergencyContactRelation: z.string().trim().max(80).optional(),
});

export function createEmployeeRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadAvatar = createUploadMiddleware(config.storageDir, 'avatars', 5 * 1024 * 1024);

  // List employees (Admin/Manager)
  router.get('/', requireAuth, requireAdmin, requirePermission('employees', 'view'), async (req, res) => {
    const auth = req.auth!;
    const { search, departmentId, status, onboardingStatus } = req.query;
    const scope = await getManagedEmployeeScope(db, auth);

    const conditions: string[] = ['e.company_id = ?'];
    const params: (string | number)[] = [auth.companyId];

    if (scope) {
      conditions.push(`e.id IN (${scope.length ? scope.join(',') : -1})`);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(e.full_name LIKE ? OR e.employee_code LIKE ? OR e.email LIKE ? OR e.job_title LIKE ?)`);
      params.push(q, q, q, q);
    }
    if (departmentId && Number(departmentId) > 0) {
      conditions.push(`e.department_id = ?`);
      params.push(Number(departmentId));
    }
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push(`e.employment_status = ?`);
      params.push(status);
    }
    if (onboardingStatus && typeof onboardingStatus === 'string' && onboardingStatus !== 'all') {
      conditions.push(`e.onboarding_status = ?`);
      params.push(onboardingStatus);
    }

    const rows = await db
        .prepare(
        `SELECT e.*, d.name AS department_name, u.username, u.status AS account_status,
                r.name AS role_name, r.display_name AS role_display_name,
                m.full_name AS manager_name,
                (SELECT COUNT(*) FROM employee_onboarding_items o WHERE o.employee_id = e.id AND o.is_completed = TRUE) AS onboarding_done,
                (SELECT COUNT(*) FROM employee_onboarding_items o WHERE o.employee_id = e.id) AS onboarding_total
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = e.company_id
         LEFT JOIN users u ON u.id = e.user_id AND u.company_id = e.company_id
         LEFT JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id AND m.company_id = e.company_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY e.id DESC`
      )
      .all(...params);

    const visibleRows = isAdminRole(auth.roleName)
      ? rows
      : (rows as Array<Record<string, unknown>>).map((r) => ({
          ...r, ni_number: '', share_code: '', passport_number: '', admin_notes: '',
        }));
    res.json({ employees: visibleRows });
  });

  // Get own profile (Employee self-service)
  router.get('/me/profile', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.status(404).json({ error: 'No employee profile linked to this user' });
      return;
    }
    const employee = await db
        .prepare(
        `SELECT e.id, e.employee_code, e.full_name, e.email, e.phone, e.address,
                e.emergency_contact_name, e.emergency_contact_phone, e.emergency_contact_relation,
                e.ni_number, e.share_code, e.passport_number, e.passport_expiry_date,
                e.right_to_work_status, e.visa_type, e.visa_expiry_date,
                e.department_id, d.name AS department_name, e.job_title,
                e.employment_type, e.employment_status, e.start_date, e.end_date,
                e.onboarding_status, e.verification_status, e.profile_photo_path,
                m.full_name AS manager_name, u.username, r.display_name AS role_display_name
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN roles r ON r.id = u.role_id
         WHERE e.id = ? AND e.company_id = ?`
      )
      .get(auth.employeeId, auth.companyId);

    const allowNameEdit = Boolean(await getSetting(db, 'allow_employee_profile_name_edit', false, auth.companyId));
    res.json({ employee, allowNameEdit });
  });

  // Update own profile (Employee self-service - restricted fields only)
  router.put('/me/profile', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(404).json({ error: 'No employee profile linked' });
        return;
      }
      const data = selfProfileSchema.parse(req.body);
      const current = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(auth.employeeId, auth.companyId) as Record<
        string,
        unknown
      >;
      const allowNameEdit = Boolean(await getSetting(db, 'allow_employee_profile_name_edit', false, auth.companyId));
      const now = nowIso();

      const nextName = allowNameEdit && data.fullName ? data.fullName : (current.full_name as string);
      await db.prepare(
        `UPDATE employees SET
          full_name = ?,
          phone = COALESCE(?, phone),
          address = COALESCE(?, address),
          emergency_contact_name = COALESCE(?, emergency_contact_name),
          emergency_contact_phone = COALESCE(?, emergency_contact_phone),
          emergency_contact_relation = COALESCE(?, emergency_contact_relation),
          updated_at = ?
         WHERE id = ? AND company_id = ?`
      ).run(
        nextName,
        data.phone ?? null,
        data.address ?? null,
        data.emergencyContactName ?? null,
        data.emergencyContactPhone ?? null,
        data.emergencyContactRelation ?? null,
        now,
        auth.employeeId,
        auth.companyId
      );

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'PROFILE_UPDATED_SELF',
        entityType: 'employee',
        entityId: auth.employeeId,
        details: 'Employee updated permitted personal profile fields',
        previousValue: {
          full_name: current.full_name,
          phone: current.phone,
          address: current.address,
          emergency_contact_name: current.emergency_contact_name,
          emergency_contact_phone: current.emergency_contact_phone,
        },
        newValue: data,
        ipAddress: req.ip || '',
      });

      await notifyAdmins(db, {
        category: 'profile',
        title: 'Employee Profile Updated',
        message: `${auth.fullName} updated their personal contact details.`,
        linkUrl: `/admin/employees/${auth.employeeId}`,
      }, auth.companyId);

      const updated = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(auth.employeeId, auth.companyId);
      res.json({ employee: updated });
    } catch (err) {
      next(err);
    }
  });

  // Upload profile photo (self or Admin)
  router.post('/:id/photo', requireAuth, uploadAvatar.single('photo'), async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const auth = req.auth!;
      if (!(await canAccessEmployee(db, auth, targetId))) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Photo file is required' });
        return;
      }
      const emp = await db.prepare(`SELECT profile_photo_path FROM employees WHERE id = ? AND company_id = ?`).get(targetId, auth.companyId) as
        | { profile_photo_path: string | null }
        | undefined;
      if (!emp) {
        res.status(404).json({ error: 'Employee not found' });
        return;
      }
      if (emp.profile_photo_path) {
        removeStoredFile(config.storageDir, emp.profile_photo_path);
      }
      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      await db.prepare(`UPDATE employees SET profile_photo_path = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
        relPath,
        nowIso(),
        targetId,
        auth.companyId
      );

      await recordAudit(db, {
        actorUserId: auth.userId,
        action: 'PROFILE_PHOTO_UPDATED',
        entityType: 'employee',
        entityId: targetId,
        details: 'Profile photo updated',
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, hasPhoto: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/photo', requireAuth, async (req, res) => {
    const targetId = Number(req.params.id);
    if (!(await canAccessEmployee(db, req.auth!, targetId))) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    const emp = await db.prepare(`SELECT profile_photo_path FROM employees WHERE id = ? AND company_id = ?`).get(targetId, req.auth!.companyId) as
      | { profile_photo_path: string | null }
      | undefined;
    if (!emp?.profile_photo_path) {
      res.status(404).json({ error: 'No profile photo' });
      return;
    }
    sendPrivateFile(req, res, config.storageDir, emp.profile_photo_path, 'avatar.png', 'image/png', true);
  });

  // Onboarding Checklist Templates (Admin configurable)
  router.get('/onboarding/templates', requireAuth, requireAdmin, async (req, res) => {
    const templates = await db
        .prepare(`SELECT * FROM onboarding_checklist_templates WHERE company_id = ? ORDER BY sort_order ASC, id ASC`)
      .all(req.auth!.companyId);
    res.json({ templates });
  });

  router.post('/onboarding/templates', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(500).optional().default(''),
        sortOrder: z.number().int().min(0).optional().default(0),
        isRequired: z.boolean().optional().default(true),
      });
      const data = schema.parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO onboarding_checklist_templates (company_id, title, description, sort_order, is_required, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, TRUE, ?)`
        )
        .run(req.auth!.companyId, data.title, data.description, data.sortOrder, data.isRequired ? 1 : 0, nowIso());
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ONBOARDING_TEMPLATE_CREATED',
        entityType: 'onboarding_template',
        entityId: Number(r.lastInsertRowid),
        details: `Created onboarding template "${data.title}"`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/onboarding/templates/:id', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(500).optional().default(''),
        sortOrder: z.number().int().min(0).optional().default(0),
        isRequired: z.boolean().optional().default(true),
        isActive: z.boolean().optional().default(true),
      });
      const data = schema.parse(req.body);
      await db.prepare(
        `UPDATE onboarding_checklist_templates
         SET title = ?, description = ?, sort_order = ?, is_required = ?, is_active = ?
         WHERE id = ? AND company_id = ?`
      ).run(data.title, data.description, data.sortOrder, data.isRequired ? 1 : 0, data.isActive ? 1 : 0, Number(req.params.id), req.auth!.companyId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/onboarding/templates/:id', requireAuth, requireStrictAdmin, async (req, res) => {
    await db.prepare(`DELETE FROM onboarding_checklist_templates WHERE id = ? AND company_id = ?`).run(Number(req.params.id), req.auth!.companyId);
    res.json({ ok: true });
  });

  // Get single employee complete 14-tab detail view
  router.get('/:id', requireAuth, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!(await canAccessEmployee(db, req.auth!, id))) {
      res.status(403).json({ error: 'Access denied to this employee record' });
      return;
    }

    const employee = await db
        .prepare(
        `SELECT e.*, d.name AS department_name, u.username, u.status AS account_status,
                u.last_login_at, u.last_logout_at, u.failed_login_attempts, u.locked_until,
                r.name AS role_name, r.display_name AS role_display_name,
                m.full_name AS manager_name, m.employee_code AS manager_code
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id
         WHERE e.id = ?`
      )
      .get(id);

    if (!employee) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const viewerIsAdmin = isAdminRole(req.auth!.roleName);
    const visibleEmployee = viewerIsAdmin
      ? employee
      : { ...(employee as Record<string, unknown>), ni_number: '', share_code: '', passport_number: '', admin_notes: '' };

    const employmentHistory = await db
        .prepare(
        `SELECT eh.*, COALESCE(ae.full_name, au.username, 'System') AS actor_name
         FROM employment_history eh
         LEFT JOIN users au ON au.id = eh.actor_user_id
         LEFT JOIN employees ae ON ae.user_id = au.id
         WHERE eh.employee_id = ? ORDER BY eh.created_at DESC`
      )
      .all(id);

    const onboardingItems = await db
        .prepare(`SELECT * FROM employee_onboarding_items WHERE employee_id = ? ORDER BY sort_order ASC, id ASC`)
      .all(id);

    const attendance = await db
        .prepare(
        `SELECT ar.*, st.name AS shift_type_name
         FROM attendance_records ar
         LEFT JOIN shift_assignments sa ON sa.id = ar.shift_assignment_id
         LEFT JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE ar.employee_id = ? ORDER BY ar.attendance_date DESC LIMIT 60`
      )
      .all(id);

    const loginActivity = await db
        .prepare(`SELECT * FROM login_events WHERE employee_id = ? ORDER BY created_at DESC LIMIT 60`)
      .all(id);

    const shifts = await db
        .prepare(
        `SELECT sa.*, st.name AS shift_type_name, st.color
         FROM shift_assignments sa
         JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE sa.employee_id = ? ORDER BY sa.shift_date DESC LIMIT 60`
      )
      .all(id);

    const leave = await db
        .prepare(
        `SELECT lr.*, lt.name AS leave_type_name
         FROM leave_requests lr
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.employee_id = ? ORDER BY lr.created_at DESC`
      )
      .all(id);

    const tasks = await db
        .prepare(
        `SELECT t.* FROM tasks t
         JOIN task_assignments ta ON ta.task_id = t.id
         WHERE ta.employee_id = ? ORDER BY t.created_at DESC`
      )
      .all(id);

    const documents = await db
        .prepare(
        `SELECT d.*, dc.name AS category_name
         FROM documents d
         LEFT JOIN document_categories dc ON dc.id = d.category_id
         WHERE d.owner_employee_id = ? ORDER BY d.created_at DESC`
      )
      .all(id);

    const payslips = viewerIsAdmin
      ? await db.prepare(`SELECT * FROM payslips WHERE employee_id = ? ORDER BY pay_year DESC, pay_month DESC`).all(id)
      : [];

    const supportTickets = await db
        .prepare(`SELECT * FROM support_tickets WHERE employee_id = ? ORDER BY created_at DESC`)
      .all(id);

    const activityHistory = await db
        .prepare(
        `SELECT * FROM audit_logs
         WHERE company_id = ? AND ((entity_type = 'employee' AND entity_id = ?)
            OR details LIKE ?)
         ORDER BY created_at DESC LIMIT 100`
      )
      .all(req.auth!.companyId, String(id), `%${(employee as { employee_code: string }).employee_code}%`);

    res.json({
      employee: visibleEmployee,
      employmentHistory,
      onboardingItems,
      attendance,
      loginActivity,
      shifts,
      leave,
      tasks,
      documents,
      payslips,
      supportTickets,
      activityHistory,
    });
  });

  // Employee timeline: one chronological story — hiring, onboarding, leave,
  // documents, acceptances, payslips (admin only), tasks, support, audit.
  router.get('/:id/timeline', requireAuth, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!(await canAccessEmployee(db, req.auth!, id))) {
      res.status(403).json({ error: 'Access denied to this employee record' });
      return;
    }
    const emp = await db.prepare(`SELECT id, full_name, employee_code, start_date, probation_end_date FROM employees WHERE id = ?`).get(id) as
      | { id: number; full_name: string; employee_code: string; start_date: string; probation_end_date: string | null } | undefined;
    if (!emp) { res.status(404).json({ error: 'Employee not found' }); return; }
    const viewerIsAdmin = isAdminRole(req.auth!.roleName);

    type Event = { date: string; type: string; title: string; detail: string };
    const events: Event[] = [];
    const pushAll = (rows: Array<Record<string, unknown>>, map: (r: Record<string, unknown>) => Event) => {
      for (const r of rows) events.push(map(r));
    };

    pushAll(await db.prepare(`SELECT * FROM employment_history WHERE employee_id = ?`).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.effective_date), type: 'employment', title: String(r.event_type).replace(/_/g, ' '), detail: String(r.details || '') }));
    pushAll(await db.prepare(
      `SELECT lr.*, lt.name AS leave_type FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id WHERE lr.employee_id = ?`
    ).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.start_date), type: 'leave', title: `${String(r.leave_type)} (${String(r.status)})`, detail: `${String(r.start_date)} to ${String(r.end_date)} • ${String(r.total_days)} day(s)${r.reason ? ` • ${String(r.reason)}` : ''}` }));
    pushAll(await db.prepare(`SELECT * FROM documents WHERE owner_employee_id = ?`).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.document_date || r.created_at).slice(0, 10), type: 'document', title: String(r.title), detail: `${String(r.folder_name || '')} • verification: ${String(r.verification_status).replace(/_/g, ' ')}` }));
    pushAll(await db.prepare(`SELECT * FROM document_acceptances WHERE employee_id = ?`).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.accepted_at).slice(0, 10), type: 'acceptance', title: `Accepted: ${String(r.document_title)}`, detail: `Typed-name acceptance by ${String(r.typed_name)}` }));
    pushAll(await db.prepare(
      `SELECT * FROM employee_onboarding_items WHERE employee_id = ? AND is_completed = TRUE AND completed_at IS NOT NULL`
    ).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.completed_at).slice(0, 10), type: 'onboarding', title: `Onboarding: ${String(r.title)}`, detail: 'Checklist item completed' }));
    if (viewerIsAdmin) {
      pushAll(await db.prepare(`SELECT * FROM payslips WHERE employee_id = ?`).all(id) as Array<Record<string, unknown>>,
        (r) => ({ date: `${String(r.pay_year)}-${String(r.pay_month).padStart(2, '0')}-01`, type: 'payslip', title: String(r.title), detail: `Payslip ${String(r.pay_month)}/${String(r.pay_year)} • ${String(r.delivery_status)}` }));
    }
    pushAll(await db.prepare(
      `SELECT t.* FROM tasks t JOIN task_assignments ta ON ta.task_id = t.id WHERE ta.employee_id = ?`
    ).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.due_date || r.created_at).slice(0, 10), type: 'task', title: String(r.title), detail: `Task • ${String(r.status).replace(/_/g, ' ')} • ${String(r.priority)} priority` }));
    pushAll(await db.prepare(`SELECT * FROM support_tickets WHERE employee_id = ?`).all(id) as Array<Record<string, unknown>>,
      (r) => ({ date: String(r.created_at).slice(0, 10), type: 'support', title: String(r.subject), detail: `${String(r.ticket_number)} • ${String(r.status).replace(/_/g, ' ')}` }));
    if (emp.probation_end_date) {
      events.push({ date: emp.probation_end_date, type: 'probation', title: 'Probation ends', detail: 'Probation review due by this date' });
    }
    events.sort((a, b) => b.date.localeCompare(a.date));
    res.json({ employee: emp, events });
  });

  // Hire / Create new employee
  router.post('/', requireAuth, requireStrictAdmin, requirePermission('employees', 'create'), async (req, res, next) => {
    try {
      const data = createEmployeeSchema.parse(req.body);
      const auth = req.auth!;
      const now = nowIso();

      if (data.roleName && !['admin', 'manager', 'employee'].includes(data.roleName)) {
        res.status(400).json({ error: 'Invalid role' });
        return;
      }
      const capacity = await checkEmployeeCapacity(db, auth.companyId, 1);
      if (!capacity.ok) {
        res.status(403).json({ error: planLimitError(capacity) });
        return;
      }
      if (data.departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId, auth.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }
      if (data.managerEmployeeId && !(await canAccessEmployee(db, auth, data.managerEmployeeId))) {
        res.status(400).json({ error: 'Manager not found in your company' }); return;
      }
      if (data.createAccount && (!data.username || !data.password)) {
        res.status(400).json({ error: 'Username and initial password are required when creating an account' });
        return;
      }

      const employeeId = await withTransaction(db, async (db) => {
        let userId: number | null = null;
        if (data.createAccount && data.username && data.password) {
          const role = await db.prepare(`SELECT id FROM roles WHERE name = ?`).get(data.roleName) as
            | { id: number }
            | undefined;
          if (!role) throw new Error('Invalid role');

          const passwordHash = hashPassword(data.password);
          const uRes = await db
        .prepare(
              `INSERT INTO users (company_id, username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 'active', TRUE, ?, ?)`
            )
            .run(auth.companyId, data.username, data.email, passwordHash, role.id, now, now);
          userId = Number(uRes.lastInsertRowid);
        }

        const nextSeq =
          (await db.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM employees`).get() as { n: number }).n;
        const empCode = data.employeeCode || `EMP-${String(nextSeq).padStart(4, '0')}`;

        const eRes = await db
        .prepare(
            `INSERT INTO employees (
              company_id, user_id, employee_code, full_name, email, phone, address,
              emergency_contact_name, emergency_contact_phone, emergency_contact_relation,
              ni_number, share_code, passport_number, passport_expiry_date, right_to_work_status, visa_type, visa_expiry_date,
              department_id, job_title, manager_employee_id, employment_type, employment_status,
              start_date, end_date, probation_end_date, onboarding_status, verification_status, admin_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 'not_submitted', ?, ?, ?)`
          )
          .run(
            auth.companyId,
            userId,
            empCode,
            data.fullName,
            data.email,
            data.phone,
            data.address,
            data.emergencyContactName,
            data.emergencyContactPhone,
            data.emergencyContactRelation,
            data.niNumber || '',
            data.shareCode || '',
            data.passportNumber || '',
            data.passportExpiryDate ?? null,
            data.rightToWorkStatus || '',
            data.visaType || '',
            data.visaExpiryDate ?? null,
            data.departmentId ?? null,
            data.jobTitle,
            data.managerEmployeeId ?? null,
            data.employmentType,
            data.startDate,
            data.endDate ?? null,
            data.probationEndDate ?? null,
            data.onboardingStatus,
            data.adminNotes,
            now,
            now
          );
        const newEmpId = Number(eRes.lastInsertRowid);

        // Generate onboarding checklist items from active templates
        const templates = await db
        .prepare(`SELECT * FROM onboarding_checklist_templates WHERE company_id = ? AND is_active = TRUE ORDER BY sort_order ASC, id ASC`)
          .all(auth.companyId) as { id: number; title: string; description: string; is_required: number; sort_order: number }[];
        const insertOb = await db.prepare(
          `INSERT INTO employee_onboarding_items (company_id, employee_id, template_id, title, description, is_required, is_completed, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
        );
        for (const tpl of templates) {
          await insertOb.run(auth.companyId, newEmpId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
        }

        await db.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, new_data_json, actor_user_id, created_at)
           VALUES (?, ?, 'hired', ?, ?, ?, ?, ?)`
        ).run(
          auth.companyId,
          newEmpId,
          data.startDate,
          `Hired as ${data.jobTitle || 'Employee'} (${empCode})`,
          JSON.stringify({ employeeCode: empCode, departmentId: data.departmentId, roleName: data.roleName }),
          auth.userId,
          now
        );

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'EMPLOYEE_HIRED',
          entityType: 'employee',
          entityId: newEmpId,
          details: `Hired employee ${data.fullName} (${empCode})`,
          newValue: { employeeCode: empCode, email: data.email, roleName: data.roleName },
          ipAddress: req.ip || '',
        });

        return newEmpId;
      });

      const created = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(employeeId, auth.companyId);
      res.status(201).json({ employee: created });
    } catch (err) {
      next(err);
    }
  });

  // Update employee details
  router.put('/:id', requireAuth, requireStrictAdmin, requirePermission('employees', 'edit'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = updateEmployeeSchema.parse(req.body);
      const auth = req.auth!;
      const existing = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
        | (Record<string, unknown> & { user_id: number | null; email: string })
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Employee not found' });
        return;
      }

      if (data.roleName && !['admin', 'manager', 'employee'].includes(data.roleName)) {
        res.status(400).json({ error: 'Invalid role' });
        return;
      }
      if (data.departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId, auth.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }
      if (data.managerEmployeeId && !(await canAccessEmployee(db, auth, data.managerEmployeeId))) {
        res.status(400).json({ error: 'Manager not found in your company' }); return;
      }
      // Only an owner may change an owner's role.
      if (data.roleName && existing.user_id && auth.roleName !== 'owner') {
        const targetRole = await db.prepare(
          `SELECT r.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.company_id = ?`
        ).get(existing.user_id, auth.companyId) as { name: string } | undefined;
        if (targetRole?.name === 'owner') {
          res.status(403).json({ error: 'Only the company owner can change the owner role' });
          return;
        }
      }

      const now = nowIso();
      await withTransaction(db, async (db) => {
        await db.prepare(
          `UPDATE employees SET
            employee_code = COALESCE(?, employee_code),
            full_name = COALESCE(?, full_name),
            email = COALESCE(?, email),
            phone = COALESCE(?, phone),
            address = COALESCE(?, address),
            emergency_contact_name = COALESCE(?, emergency_contact_name),
            emergency_contact_phone = COALESCE(?, emergency_contact_phone),
            emergency_contact_relation = COALESCE(?, emergency_contact_relation),
            ni_number = COALESCE(?, ni_number),
            share_code = COALESCE(?, share_code),
            passport_number = COALESCE(?, passport_number),
            passport_expiry_date = ?,
            right_to_work_status = COALESCE(?, right_to_work_status),
            visa_type = COALESCE(?, visa_type),
            visa_expiry_date = ?,
            department_id = ?,
            job_title = COALESCE(?, job_title),
            manager_employee_id = ?,
            employment_type = COALESCE(?, employment_type),
            start_date = COALESCE(?, start_date),
            end_date = ?,
            probation_end_date = ?,
            onboarding_status = COALESCE(?, onboarding_status),
            admin_notes = COALESCE(?, admin_notes),
            updated_at = ?
          WHERE id = ? AND company_id = ?`
        ).run(
          data.employeeCode ?? null,
          data.fullName ?? null,
          data.email ?? null,
          data.phone ?? null,
          data.address ?? null,
          data.emergencyContactName ?? null,
          data.emergencyContactPhone ?? null,
          data.emergencyContactRelation ?? null,
          data.niNumber ?? null,
          data.shareCode ?? null,
          data.passportNumber ?? null,
          data.passportExpiryDate !== undefined ? data.passportExpiryDate : (existing.passport_expiry_date as string | null),
          data.rightToWorkStatus ?? null,
          data.visaType ?? null,
          data.visaExpiryDate !== undefined ? data.visaExpiryDate : (existing.visa_expiry_date as string | null),
          data.departmentId !== undefined ? data.departmentId : (existing.department_id as number | null),
          data.jobTitle ?? null,
          data.managerEmployeeId !== undefined ? data.managerEmployeeId : (existing.manager_employee_id as number | null),
          data.employmentType ?? null,
          data.startDate ?? null,
          data.endDate !== undefined ? data.endDate : (existing.end_date as string | null),
          data.probationEndDate !== undefined ? data.probationEndDate : ((existing.probation_end_date as string | null) ?? null),
          data.onboardingStatus ?? null,
          data.adminNotes ?? null,
          now,
          id,
          auth.companyId
        );

        if (existing.user_id) {
          if (data.email) {
            await db.prepare(`UPDATE users SET email = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
              data.email,
              now,
              existing.user_id,
              auth.companyId
            );
          }
          if (data.roleName) {
            const role = await db.prepare(`SELECT id FROM roles WHERE name = ?`).get(data.roleName) as
              | { id: number }
              | undefined;
            if (role) {
              await db.prepare(`UPDATE users SET role_id = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
                role.id,
                now,
                existing.user_id,
                auth.companyId
              );
            }
          }
        }

        await db.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, previous_data_json, new_data_json, actor_user_id, created_at)
           VALUES (?, ?, 'updated', ?, 'Employee details updated by Admin', ?, ?, ?, ?)`
        ).run(auth.companyId, id, now.slice(0, 10), JSON.stringify(existing), JSON.stringify(data), auth.userId, now);

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'EMPLOYEE_UPDATED',
          entityType: 'employee',
          entityId: id,
          details: `Updated employee record #${id}`,
          previousValue: existing,
          newValue: data,
          ipAddress: req.ip || '',
        });
      });

      const updated = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(id, auth.companyId);
      res.json({ employee: updated });
    } catch (err) {
      next(err);
    }
  });

  // Lifecycle transition: activate, deactivate, suspend, terminate, archive, rehire
  router.post('/:id/lifecycle', requireAuth, requireStrictAdmin, requirePermission('employees', 'edit'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { action, effectiveDate, reason } = lifecycleSchema.parse(req.body);
      const auth = req.auth!;
      const emp = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
        | { id: number; user_id: number | null; full_name: string; employee_code: string; employment_status: string }
        | undefined;
      if (!emp) {
        res.status(404).json({ error: 'Employee not found' });
        return;
      }

      const now = nowIso();
      const effDate = effectiveDate || now.slice(0, 10);

      const statusMap: Record<string, { empStatus: string; userStatus: string; historyEvent: string }> = {
        activate: { empStatus: 'active', userStatus: 'active', historyEvent: 'reactivated' },
        rehire: { empStatus: 'active', userStatus: 'active', historyEvent: 'rehired' },
        deactivate: { empStatus: 'inactive', userStatus: 'inactive', historyEvent: 'deactivated' },
        suspend: { empStatus: 'suspended', userStatus: 'suspended', historyEvent: 'suspended' },
        terminate: { empStatus: 'terminated', userStatus: 'inactive', historyEvent: 'terminated' },
        archive: { empStatus: 'archived', userStatus: 'archived', historyEvent: 'archived' },
      };

      const mapped = statusMap[action];
      await withTransaction(db, async (db) => {
        if (action === 'terminate') {
          await db.prepare(
            `UPDATE employees SET employment_status = ?, end_date = ?, updated_at = ? WHERE id = ? AND company_id = ?`
          ).run(mapped.empStatus, effDate, now, id, auth.companyId);
        } else if (action === 'rehire') {
          await db.prepare(
            `UPDATE employees SET employment_status = ?, start_date = ?, end_date = NULL, updated_at = ? WHERE id = ? AND company_id = ?`
          ).run(mapped.empStatus, effDate, now, id, auth.companyId);
        } else {
          await db.prepare(`UPDATE employees SET employment_status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
            mapped.empStatus,
            now,
            id,
            auth.companyId
          );
        }

        if (emp.user_id) {
          await db.prepare(`UPDATE users SET status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
            mapped.userStatus,
            now,
            emp.user_id,
            auth.companyId
          );
          if (mapped.userStatus !== 'active') {
            await db.prepare(
              `UPDATE sessions SET terminated_at = ?, termination_reason = 'admin_terminated'
               WHERE user_id = ? AND termination_reason = 'active'`
            ).run(now, emp.user_id);
          }
        }

        await db.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, previous_data_json, new_data_json, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          auth.companyId,
          id,
          mapped.historyEvent,
          effDate,
          reason,
          JSON.stringify({ employment_status: emp.employment_status }),
          JSON.stringify({ employment_status: mapped.empStatus, action }),
          auth.userId,
          now
        );

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: `EMPLOYEE_${action.toUpperCase()}`,
          entityType: 'employee',
          entityId: id,
          details: `${action} employee ${emp.full_name} (${emp.employee_code})`,
          previousValue: { employment_status: emp.employment_status },
          newValue: { employment_status: mapped.empStatus },
          reason,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true, employment_status: mapped.empStatus });
    } catch (err) {
      next(err);
    }
  });

  // Admin password reset for employee
  router.post('/:id/reset-password', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { newPassword, mustChangePassword } = z
        .object({
          newPassword: z.string().min(8).max(200),
          mustChangePassword: z.boolean().optional().default(true),
        })
        .parse(req.body);
      const emp = await db.prepare(`SELECT user_id, full_name, employee_code FROM employees WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { user_id: number | null; full_name: string; employee_code: string }
        | undefined;
      if (!emp?.user_id) {
        res.status(404).json({ error: 'Employee does not have a login account' });
        return;
      }

      const now = nowIso();
      const hash = hashPassword(newPassword);
      await db.prepare(
        `UPDATE users SET password_hash = ?, must_change_password = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ?`
      ).run(hash, mustChangePassword ? 1 : 0, now, emp.user_id);

      await db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'password_reset'
         WHERE user_id = ? AND termination_reason = 'active'`
      ).run(now, emp.user_id);

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'user',
        entityId: emp.user_id,
        details: `Admin reset password for ${emp.full_name} (${emp.employee_code})`,
        ipAddress: req.ip || '',
      });

      await notifyUser(db, {
        userId: emp.user_id,
        category: 'security',
        title: 'Password Reset by Administrator',
        message: 'Your account password has been reset by an administrator.',
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });


  // Admin: invite / resend login link. Emails a secure, expiring, single-use
  // set-password link by SMTP when configured, otherwise returns a prepared
  // email for the admin to copy/send manually. No plain-text password is
  // ever emailed, stored, or written to the audit log.
  router.post('/:id/send-login-details', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const emp = await db.prepare(
        `SELECT e.id, e.full_name, e.employee_code, e.email, e.user_id, u.username
         FROM employees e LEFT JOIN users u ON u.id = e.user_id AND u.company_id = e.company_id WHERE e.id = ? AND e.company_id = ?`
      ).get(id, req.auth!.companyId) as
        | { id: number; full_name: string; employee_code: string; email: string; user_id: number | null; username: string | null }
        | undefined;
      if (!emp) { res.status(404).json({ error: 'Employee not found' }); return; }
      if (!emp.user_id || !emp.username) {
        res.status(400).json({ error: 'This employee does not have a login account yet. Create their account first.' });
        return;
      }
      if (!emp.email) { res.status(400).json({ error: 'Employee has no email address on record.' }); return; }

      const settings = await getAllSettings(db, req.auth!.companyId);
      const companyName = String(settings.company_name || 'Your company');
      // Secure single-use invite link (72h) — no plain-text password is
      // emailed or stored. Resending revokes the previous link.
      const { token, expiresAt } = await createAccountLink(db, {
        userId: emp.user_id, employeeId: id, purpose: 'invite', createdByUserId: req.auth!.userId, ttlHours: 72,
      });
      const inviteUrl = `${(config.appPublicUrl || config.appOrigin || '').replace(/\/$/, '')}/set-password?token=${encodeURIComponent(token)}`;
      const email = {
        to: emp.email,
        subject: `You're invited to the ${companyName} employee portal`,
        text: [
          `Hello ${emp.full_name},`,
          '',
          `${companyName} has created your employee portal account.`,
          '',
          `Set your password and get started here (link expires in 72 hours and can be used once):`,
          inviteUrl,
          '',
          `Your username is: ${emp.username}`,
          '',
          'After setting your password you can sign in any time with your username or email.',
          'Please do not share this link with anyone.',
          '',
          `If you were not expecting this email, please contact ${companyName} straight away.`,
        ].join('\n'),
      };
      const result = await sendEmail(config, email);
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'LOGIN_DETAILS_SENT',
        entityType: 'employee',
        entityId: id,
        details: `Invite link ${result.sent ? 'emailed' : 'prepared for manual sending'} for ${emp.full_name} (${emp.employee_code})`,
        ipAddress: req.ip || '',
      });
      await notifyUser(db, {
        userId: emp.user_id,
        category: 'security',
        title: 'Portal Invite Issued',
        message: 'Your administrator has issued a secure invite link to set your password.',
      });
      res.json({ sent: result.sent, reason: result.reason || null, prepared: result.prepared || null, to: emp.email, expiresAt });
    } catch (err) { next(err); }
  });

  // Admin: revoke any outstanding invite/reset links for this employee
  router.post('/:id/revoke-invites', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const emp = await db.prepare(`SELECT user_id, full_name, employee_code FROM employees WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { user_id: number | null; full_name: string; employee_code: string } | undefined;
      if (!emp) { res.status(404).json({ error: 'Employee not found' }); return; }
      const revoked = emp.user_id ? await revokeAccountLinks(db, emp.user_id) : 0;
      await recordAudit(db, {
        actorUserId: req.auth!.userId, action: 'INVITES_REVOKED', entityType: 'employee', entityId: id,
        details: `Revoked ${revoked} outstanding invite/reset link(s) for ${emp.full_name} (${emp.employee_code})`,
        ipAddress: req.ip || '',
      });
      res.json({ ok: true, revoked });
    } catch (err) { next(err); }
  });

  // Admin: generate a branded offer-letter PDF for this employee, save it to
  // their documents (Employment Contract), and return it for download.
  router.post('/:id/offer-letter', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z.object({
        salaryGbp: z.number().min(0).max(10000000).nullable().optional(),
        salaryPeriod: z.enum(['year', 'month', 'hour']).optional().default('year'),
        hoursPerWeek: z.number().min(0).max(80).nullable().optional(),
        workLocation: z.string().trim().max(200).optional().default(''),
        probationMonths: z.number().int().min(0).max(24).nullable().optional(),
        noticePeriod: z.string().trim().max(200).optional().default(''),
        annualLeaveDays: z.number().min(0).max(60).nullable().optional(),
        additionalTerms: z.string().max(3000).optional().default(''),
        saveToDocuments: z.boolean().optional().default(true),
      }).parse(req.body ?? {});
      const emp = await db.prepare(
        `SELECT e.*, d.name AS department_name, m.full_name AS manager_name
         FROM employees e LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = e.company_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id AND m.company_id = e.company_id
         WHERE e.id = ? AND e.company_id = ?`
      ).get(id, req.auth!.companyId) as Record<string, unknown> | undefined;
      if (!emp) { res.status(404).json({ error: 'Employee not found' }); return; }

      const settings = await getAllSettings(db, req.auth!.companyId);
      const pdf = await generateOfferLetterPdf({
        companyName: String(settings.company_name || 'Company'),
        companyAddress: String(settings.company_address || ''),
        companyEmail: String(settings.company_email || ''),
        brandColor: String(settings.brand_color || '#2563eb'),
        employeeName: String(emp.full_name),
        employeeCode: String(emp.employee_code),
        jobTitle: String(emp.job_title || ''),
        departmentName: (emp.department_name as string) || null,
        managerName: (emp.manager_name as string) || null,
        employmentType: String(emp.employment_type || 'full_time'),
        startDate: String(emp.start_date),
        salaryGbp: data.salaryGbp ?? null,
        salaryPeriod: data.salaryPeriod,
        hoursPerWeek: data.hoursPerWeek ?? null,
        workLocation: data.workLocation,
        probationMonths: data.probationMonths ?? null,
        noticePeriod: data.noticePeriod,
        annualLeaveDays: data.annualLeaveDays ?? Number(settings.default_annual_leave_days || 20),
        additionalTerms: data.additionalTerms,
      });

      const filename = `Offer-Letter-${String(emp.employee_code)}.pdf`;
      let documentId: number | null = null;
      if (data.saveToDocuments) {
        const storedName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.pdf`;
        const storedPath = await storeBuffer(config.storageDir, 'documents', storedName, pdf, 'application/pdf');
        const category = await db.prepare(
          `SELECT id FROM document_categories WHERE company_id = ? AND name = 'Employment Contract' LIMIT 1`
        ).get(req.auth!.companyId) as { id: number } | undefined;
        const now = nowIso();
        const r = await db.prepare(
          `INSERT INTO documents (
            company_id, title, category_id, folder_name, owner_employee_id, scope, original_filename,
            stored_path, mime_type, file_size, version, document_date, notes, is_private,
            verification_status, uploaded_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'contract', ?, ?, 'application/pdf', ?, 1, ?, ?, 1, 'not_submitted', ?, ?, ?)`
        ).run(
          req.auth!.companyId,
          `Offer Letter — ${String(emp.full_name)}`,
          category?.id ?? null,
          `${String(emp.start_date).slice(0, 4)}/Employment Contract`,
          id,
          filename,
          storedPath,
          pdf.length,
          String(emp.start_date),
          'Generated offer letter (summary of terms; full contract issued separately).',
          req.auth!.userId,
          now,
          now
        );
        documentId = Number(r.lastInsertRowid);
      }
      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'OFFER_LETTER_GENERATED',
        entityType: 'employee',
        entityId: id,
        details: `Generated offer letter for ${String(emp.full_name)} (${String(emp.employee_code)})${documentId ? `, saved as document #${documentId}` : ''}`,
        ipAddress: req.ip || '',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      if (documentId) res.setHeader('X-Document-Id', String(documentId));
      res.send(pdf);
    } catch (err) { next(err); }
  });

  // Update individual onboarding checklist item
  router.put('/:id/onboarding/:itemId', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const empId = Number(req.params.id);
      const itemId = Number(req.params.itemId);
      const { isCompleted, notes } = z
        .object({
          isCompleted: z.boolean(),
          notes: z.string().max(1000).optional().default(''),
        })
        .parse(req.body);

      const empCheck = await db.prepare(`SELECT id FROM employees WHERE id = ? AND company_id = ?`).get(empId, req.auth!.companyId);
      if (!empCheck) { res.status(404).json({ error: 'Employee not found' }); return; }
      const now = nowIso();
      await db.prepare(
        `UPDATE employee_onboarding_items
         SET is_completed = ?, completed_by_user_id = ?, completed_at = ?, notes = ?
         WHERE id = ? AND employee_id = ? AND company_id = ?`
      ).run(
        isCompleted ? 1 : 0,
        isCompleted ? req.auth!.userId : null,
        isCompleted ? now : null,
        notes,
        itemId,
        empId,
        req.auth!.companyId
      );

      // Recalculate overall onboarding status automatically if needed
      const counts = await db
        .prepare(
          `SELECT COUNT(*) AS total, SUM(CASE WHEN is_completed = TRUE THEN 1 ELSE 0 END) AS done
           FROM employee_onboarding_items WHERE employee_id = ? AND company_id = ?`
        )
        .get(empId, req.auth!.companyId) as { total: number; done: number };
      const autoStatus =
        counts.total > 0 && counts.done === counts.total
          ? 'completed'
          : counts.done > 0
            ? 'in_progress'
            : 'pending';
      await db.prepare(`UPDATE employees SET onboarding_status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
        autoStatus,
        now,
        empId,
        req.auth!.companyId
      );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ONBOARDING_ITEM_UPDATED',
        entityType: 'employee',
        entityId: empId,
        details: `Onboarding item #${itemId} marked ${isCompleted ? 'completed' : 'incomplete'}`,
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, onboarding_status: autoStatus });
    } catch (err) {
      next(err);
    }
  });

  // Admin only permanent deletion (when legally appropriate & explicitly confirmed)
  router.delete('/:id', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { reason, confirmCode } = z
        .object({
          reason: z.string().trim().min(5),
          confirmCode: z.string().trim().min(1),
        })
        .parse(req.body);
      const emp = await db.prepare(`SELECT * FROM employees WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { id: number; user_id: number | null; employee_code: string; full_name: string }
        | undefined;
      if (!emp) {
        res.status(404).json({ error: 'Employee not found' });
        return;
      }
      if (emp.employee_code !== confirmCode) {
        res.status(400).json({ error: 'Confirmation employee code does not match' });
        return;
      }
      if (emp.user_id === req.auth!.userId) {
        res.status(400).json({ error: 'Cannot permanently delete your own account' });
        return;
      }

      await withTransaction(db, async (db) => {
        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'EMPLOYEE_PERMANENTLY_DELETED',
          entityType: 'employee',
          entityId: id,
          details: `Permanently deleted employee ${emp.full_name} (${emp.employee_code})`,
          previousValue: emp,
          reason,
          ipAddress: req.ip || '',
        });
        await db.prepare(`DELETE FROM employees WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
        if (emp.user_id) {
          await db.prepare(`DELETE FROM users WHERE id = ? AND company_id = ?`).run(emp.user_id, req.auth!.companyId);
        }
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
