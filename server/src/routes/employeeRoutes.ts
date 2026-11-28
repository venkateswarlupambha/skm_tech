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
} from '../storage/fileStorage.js';
import { getSetting } from '../services/settingsService.js';

const createEmployeeSchema = z.object({
  employeeCode: z.string().trim().min(2).max(40).optional(),
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  emergencyContactName: z.string().trim().max(150).optional().default(''),
  emergencyContactPhone: z.string().trim().max(40).optional().default(''),
  emergencyContactRelation: z.string().trim().max(80).optional().default(''),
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
  adminNotes: z.string().max(2000).optional().default(''),
  createAccount: z.boolean().default(true),
  username: z.string().trim().min(3).max(80).optional(),
  password: z.string().min(8).max(200).optional(),
  roleName: z.enum(['super_admin', 'admin', 'manager', 'employee']).default('employee'),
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
  departmentId: z.number().int().positive().nullable().optional(),
  jobTitle: z.string().trim().max(120).optional(),
  managerEmployeeId: z.number().int().positive().nullable().optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern', 'temporary']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  onboardingStatus: z.enum(['pending', 'in_progress', 'completed', 'on_hold']).optional(),
  adminNotes: z.string().max(2000).optional(),
  roleName: z.enum(['super_admin', 'admin', 'manager', 'employee']).optional(),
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
  router.get('/', requireAuth, requireAdmin, requirePermission('employees', 'view'), (req, res) => {
    const auth = req.auth!;
    const { search, departmentId, status, onboardingStatus } = req.query;
    const scope = getManagedEmployeeScope(db, auth);

    const conditions: string[] = ['1=1'];
    const params: (string | number)[] = [];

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

    const rows = db
      .prepare(
        `SELECT e.*, d.name AS department_name, u.username, u.status AS account_status,
                r.name AS role_name, r.display_name AS role_display_name,
                m.full_name AS manager_name,
                (SELECT COUNT(*) FROM employee_onboarding_items o WHERE o.employee_id = e.id AND o.is_completed = 1) AS onboarding_done,
                (SELECT COUNT(*) FROM employee_onboarding_items o WHERE o.employee_id = e.id) AS onboarding_total
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY e.id DESC`
      )
      .all(...params);

    res.json({ employees: rows });
  });

  // Get own profile (Employee self-service)
  router.get('/me/profile', requireAuth, (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.status(404).json({ error: 'No employee profile linked to this user' });
      return;
    }
    const employee = db
      .prepare(
        `SELECT e.id, e.employee_code, e.full_name, e.email, e.phone, e.address,
                e.emergency_contact_name, e.emergency_contact_phone, e.emergency_contact_relation,
                e.department_id, d.name AS department_name, e.job_title,
                e.employment_type, e.employment_status, e.start_date, e.end_date,
                e.onboarding_status, e.verification_status, e.profile_photo_path,
                m.full_name AS manager_name, u.username, r.display_name AS role_display_name
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         LEFT JOIN employees m ON m.id = e.manager_employee_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN roles r ON r.id = u.role_id
         WHERE e.id = ?`
      )
      .get(auth.employeeId);

    const allowNameEdit = Boolean(getSetting(db, 'allow_employee_profile_name_edit', false));
    res.json({ employee, allowNameEdit });
  });

  // Update own profile (Employee self-service - restricted fields only)
  router.put('/me/profile', requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(404).json({ error: 'No employee profile linked' });
        return;
      }
      const data = selfProfileSchema.parse(req.body);
      const current = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(auth.employeeId) as Record<
        string,
        unknown
      >;
      const allowNameEdit = Boolean(getSetting(db, 'allow_employee_profile_name_edit', false));
      const now = nowIso();

      const nextName = allowNameEdit && data.fullName ? data.fullName : (current.full_name as string);
      db.prepare(
        `UPDATE employees SET
          full_name = ?,
          phone = COALESCE(?, phone),
          address = COALESCE(?, address),
          emergency_contact_name = COALESCE(?, emergency_contact_name),
          emergency_contact_phone = COALESCE(?, emergency_contact_phone),
          emergency_contact_relation = COALESCE(?, emergency_contact_relation),
          updated_at = ?
         WHERE id = ?`
      ).run(
        nextName,
        data.phone ?? null,
        data.address ?? null,
        data.emergencyContactName ?? null,
        data.emergencyContactPhone ?? null,
        data.emergencyContactRelation ?? null,
        now,
        auth.employeeId
      );

      recordAudit(db, {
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

      notifyAdmins(db, {
        category: 'profile',
        title: 'Employee Profile Updated',
        message: `${auth.fullName} updated their personal contact details.`,
        linkUrl: `/admin/employees/${auth.employeeId}`,
      });

      const updated = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(auth.employeeId);
      res.json({ employee: updated });
    } catch (err) {
      next(err);
    }
  });

  // Upload profile photo (self or Admin)
  router.post('/:id/photo', requireAuth, uploadAvatar.single('photo'), (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const auth = req.auth!;
      if (auth.employeeId !== targetId && !isAdminRole(auth.roleName)) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Photo file is required' });
        return;
      }
      const emp = db.prepare(`SELECT profile_photo_path FROM employees WHERE id = ?`).get(targetId) as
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
      db.prepare(`UPDATE employees SET profile_photo_path = ?, updated_at = ? WHERE id = ?`).run(
        relPath,
        nowIso(),
        targetId
      );

      recordAudit(db, {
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

  router.get('/:id/photo', requireAuth, (req, res) => {
    const targetId = Number(req.params.id);
    if (!canAccessEmployee(db, req.auth!, targetId)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    const emp = db.prepare(`SELECT profile_photo_path FROM employees WHERE id = ?`).get(targetId) as
      | { profile_photo_path: string | null }
      | undefined;
    if (!emp?.profile_photo_path) {
      res.status(404).json({ error: 'No profile photo' });
      return;
    }
    sendPrivateFile(req, res, config.storageDir, emp.profile_photo_path, 'avatar.png', 'image/png', true);
  });

  // Onboarding Checklist Templates (Admin configurable)
  router.get('/onboarding/templates', requireAuth, requireAdmin, (_req, res) => {
    const templates = db
      .prepare(`SELECT * FROM onboarding_checklist_templates ORDER BY sort_order ASC, id ASC`)
      .all();
    res.json({ templates });
  });

  router.post('/onboarding/templates', requireAuth, requireStrictAdmin, (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(500).optional().default(''),
        sortOrder: z.number().int().min(0).optional().default(0),
        isRequired: z.boolean().optional().default(true),
      });
      const data = schema.parse(req.body);
      const r = db
        .prepare(
          `INSERT INTO onboarding_checklist_templates (title, description, sort_order, is_required, is_active, created_at)
           VALUES (?, ?, ?, ?, 1, ?)`
        )
        .run(data.title, data.description, data.sortOrder, data.isRequired ? 1 : 0, nowIso());
      recordAudit(db, {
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

  router.put('/onboarding/templates/:id', requireAuth, requireStrictAdmin, (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(500).optional().default(''),
        sortOrder: z.number().int().min(0).optional().default(0),
        isRequired: z.boolean().optional().default(true),
        isActive: z.boolean().optional().default(true),
      });
      const data = schema.parse(req.body);
      db.prepare(
        `UPDATE onboarding_checklist_templates
         SET title = ?, description = ?, sort_order = ?, is_required = ?, is_active = ?
         WHERE id = ?`
      ).run(data.title, data.description, data.sortOrder, data.isRequired ? 1 : 0, data.isActive ? 1 : 0, Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/onboarding/templates/:id', requireAuth, requireStrictAdmin, (req, res) => {
    db.prepare(`DELETE FROM onboarding_checklist_templates WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  // Get single employee complete 14-tab detail view
  router.get('/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!canAccessEmployee(db, req.auth!, id)) {
      res.status(403).json({ error: 'Access denied to this employee record' });
      return;
    }

    const employee = db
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

    const employmentHistory = db
      .prepare(
        `SELECT eh.*, COALESCE(ae.full_name, au.username, 'System') AS actor_name
         FROM employment_history eh
         LEFT JOIN users au ON au.id = eh.actor_user_id
         LEFT JOIN employees ae ON ae.user_id = au.id
         WHERE eh.employee_id = ? ORDER BY eh.created_at DESC`
      )
      .all(id);

    const onboardingItems = db
      .prepare(`SELECT * FROM employee_onboarding_items WHERE employee_id = ? ORDER BY sort_order ASC, id ASC`)
      .all(id);

    const attendance = db
      .prepare(
        `SELECT ar.*, st.name AS shift_type_name
         FROM attendance_records ar
         LEFT JOIN shift_assignments sa ON sa.id = ar.shift_assignment_id
         LEFT JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE ar.employee_id = ? ORDER BY ar.attendance_date DESC LIMIT 60`
      )
      .all(id);

    const loginActivity = db
      .prepare(`SELECT * FROM login_events WHERE employee_id = ? ORDER BY created_at DESC LIMIT 60`)
      .all(id);

    const shifts = db
      .prepare(
        `SELECT sa.*, st.name AS shift_type_name, st.color
         FROM shift_assignments sa
         JOIN shift_types st ON st.id = sa.shift_type_id
         WHERE sa.employee_id = ? ORDER BY sa.shift_date DESC LIMIT 60`
      )
      .all(id);

    const leave = db
      .prepare(
        `SELECT lr.*, lt.name AS leave_type_name
         FROM leave_requests lr
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.employee_id = ? ORDER BY lr.created_at DESC`
      )
      .all(id);

    const tasks = db
      .prepare(
        `SELECT t.* FROM tasks t
         JOIN task_assignments ta ON ta.task_id = t.id
         WHERE ta.employee_id = ? ORDER BY t.created_at DESC`
      )
      .all(id);

    const documents = db
      .prepare(
        `SELECT d.*, dc.name AS category_name
         FROM documents d
         LEFT JOIN document_categories dc ON dc.id = d.category_id
         WHERE d.owner_employee_id = ? ORDER BY d.created_at DESC`
      )
      .all(id);

    const payslips = db
      .prepare(`SELECT * FROM payslips WHERE employee_id = ? ORDER BY pay_year DESC, pay_month DESC`)
      .all(id);

    const supportTickets = db
      .prepare(`SELECT * FROM support_tickets WHERE employee_id = ? ORDER BY created_at DESC`)
      .all(id);

    const activityHistory = db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE (entity_type = 'employee' AND entity_id = ?)
            OR details LIKE ?
         ORDER BY created_at DESC LIMIT 100`
      )
      .all(String(id), `%${(employee as { employee_code: string }).employee_code}%`);

    res.json({
      employee,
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

  // Hire / Create new employee
  router.post('/', requireAuth, requireStrictAdmin, requirePermission('employees', 'create'), (req, res, next) => {
    try {
      const data = createEmployeeSchema.parse(req.body);
      const auth = req.auth!;
      const now = nowIso();

      if (data.roleName === 'super_admin' && auth.roleName !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Admin can assign the Super Admin role' });
        return;
      }
      if (data.createAccount && (!data.username || !data.password)) {
        res.status(400).json({ error: 'Username and initial password are required when creating an account' });
        return;
      }

      const employeeId = withTransaction(db, () => {
        let userId: number | null = null;
        if (data.createAccount && data.username && data.password) {
          const role = db.prepare(`SELECT id FROM roles WHERE name = ?`).get(data.roleName) as
            | { id: number }
            | undefined;
          if (!role) throw new Error('Invalid role');

          const passwordHash = hashPassword(data.password);
          const uRes = db
            .prepare(
              `INSERT INTO users (username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'active', 1, ?, ?)`
            )
            .run(data.username, data.email, passwordHash, role.id, now, now);
          userId = Number(uRes.lastInsertRowid);
        }

        const nextSeq =
          (db.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM employees`).get() as { n: number }).n;
        const empCode = data.employeeCode || `SKM-${String(nextSeq).padStart(4, '0')}`;

        const eRes = db
          .prepare(
            `INSERT INTO employees (
              user_id, employee_code, full_name, email, phone, address,
              emergency_contact_name, emergency_contact_phone, emergency_contact_relation,
              department_id, job_title, manager_employee_id, employment_type, employment_status,
              start_date, end_date, onboarding_status, verification_status, admin_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 'not_submitted', ?, ?, ?)`
          )
          .run(
            userId,
            empCode,
            data.fullName,
            data.email,
            data.phone,
            data.address,
            data.emergencyContactName,
            data.emergencyContactPhone,
            data.emergencyContactRelation,
            data.departmentId ?? null,
            data.jobTitle,
            data.managerEmployeeId ?? null,
            data.employmentType,
            data.startDate,
            data.endDate ?? null,
            data.onboardingStatus,
            data.adminNotes,
            now,
            now
          );
        const newEmpId = Number(eRes.lastInsertRowid);

        // Generate onboarding checklist items from active templates
        const templates = db
          .prepare(`SELECT * FROM onboarding_checklist_templates WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
          .all() as { id: number; title: string; description: string; is_required: number; sort_order: number }[];
        const insertOb = db.prepare(
          `INSERT INTO employee_onboarding_items (employee_id, template_id, title, description, is_required, is_completed, sort_order)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        );
        for (const tpl of templates) {
          insertOb.run(newEmpId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
        }

        db.prepare(
          `INSERT INTO employment_history (employee_id, event_type, effective_date, details, new_data_json, actor_user_id, created_at)
           VALUES (?, 'hired', ?, ?, ?, ?, ?)`
        ).run(
          newEmpId,
          data.startDate,
          `Hired as ${data.jobTitle || 'Employee'} (${empCode})`,
          JSON.stringify({ employeeCode: empCode, departmentId: data.departmentId, roleName: data.roleName }),
          auth.userId,
          now
        );

        recordAudit(db, {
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

      const created = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(employeeId);
      res.status(201).json({ employee: created });
    } catch (err) {
      next(err);
    }
  });

  // Update employee details
  router.put('/:id', requireAuth, requireStrictAdmin, requirePermission('employees', 'edit'), (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = updateEmployeeSchema.parse(req.body);
      const auth = req.auth!;
      const existing = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(id) as
        | (Record<string, unknown> & { user_id: number | null; email: string })
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Employee not found' });
        return;
      }

      if (data.roleName === 'super_admin' && auth.roleName !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Admin can assign the Super Admin role' });
        return;
      }

      const now = nowIso();
      withTransaction(db, () => {
        db.prepare(
          `UPDATE employees SET
            employee_code = COALESCE(?, employee_code),
            full_name = COALESCE(?, full_name),
            email = COALESCE(?, email),
            phone = COALESCE(?, phone),
            address = COALESCE(?, address),
            emergency_contact_name = COALESCE(?, emergency_contact_name),
            emergency_contact_phone = COALESCE(?, emergency_contact_phone),
            emergency_contact_relation = COALESCE(?, emergency_contact_relation),
            department_id = ?,
            job_title = COALESCE(?, job_title),
            manager_employee_id = ?,
            employment_type = COALESCE(?, employment_type),
            start_date = COALESCE(?, start_date),
            end_date = ?,
            onboarding_status = COALESCE(?, onboarding_status),
            admin_notes = COALESCE(?, admin_notes),
            updated_at = ?
          WHERE id = ?`
        ).run(
          data.employeeCode ?? null,
          data.fullName ?? null,
          data.email ?? null,
          data.phone ?? null,
          data.address ?? null,
          data.emergencyContactName ?? null,
          data.emergencyContactPhone ?? null,
          data.emergencyContactRelation ?? null,
          data.departmentId !== undefined ? data.departmentId : (existing.department_id as number | null),
          data.jobTitle ?? null,
          data.managerEmployeeId !== undefined ? data.managerEmployeeId : (existing.manager_employee_id as number | null),
          data.employmentType ?? null,
          data.startDate ?? null,
          data.endDate !== undefined ? data.endDate : (existing.end_date as string | null),
          data.onboardingStatus ?? null,
          data.adminNotes ?? null,
          now,
          id
        );

        if (existing.user_id) {
          if (data.email) {
            db.prepare(`UPDATE users SET email = ?, updated_at = ? WHERE id = ?`).run(
              data.email,
              now,
              existing.user_id
            );
          }
          if (data.roleName) {
            const role = db.prepare(`SELECT id FROM roles WHERE name = ?`).get(data.roleName) as
              | { id: number }
              | undefined;
            if (role) {
              db.prepare(`UPDATE users SET role_id = ?, updated_at = ? WHERE id = ?`).run(
                role.id,
                now,
                existing.user_id
              );
            }
          }
        }

        db.prepare(
          `INSERT INTO employment_history (employee_id, event_type, effective_date, details, previous_data_json, new_data_json, actor_user_id, created_at)
           VALUES (?, 'updated', ?, 'Employee details updated by Admin', ?, ?, ?, ?)`
        ).run(id, now.slice(0, 10), JSON.stringify(existing), JSON.stringify(data), auth.userId, now);

        recordAudit(db, {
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

      const updated = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(id);
      res.json({ employee: updated });
    } catch (err) {
      next(err);
    }
  });

  // Lifecycle transition: activate, deactivate, suspend, terminate, archive, rehire
  router.post('/:id/lifecycle', requireAuth, requireStrictAdmin, requirePermission('employees', 'edit'), (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { action, effectiveDate, reason } = lifecycleSchema.parse(req.body);
      const auth = req.auth!;
      const emp = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(id) as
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
      withTransaction(db, () => {
        if (action === 'terminate') {
          db.prepare(
            `UPDATE employees SET employment_status = ?, end_date = ?, updated_at = ? WHERE id = ?`
          ).run(mapped.empStatus, effDate, now, id);
        } else if (action === 'rehire') {
          db.prepare(
            `UPDATE employees SET employment_status = ?, start_date = ?, end_date = NULL, updated_at = ? WHERE id = ?`
          ).run(mapped.empStatus, effDate, now, id);
        } else {
          db.prepare(`UPDATE employees SET employment_status = ?, updated_at = ? WHERE id = ?`).run(
            mapped.empStatus,
            now,
            id
          );
        }

        if (emp.user_id) {
          db.prepare(`UPDATE users SET status = ?, updated_at = ? WHERE id = ?`).run(
            mapped.userStatus,
            now,
            emp.user_id
          );
          if (mapped.userStatus !== 'active') {
            db.prepare(
              `UPDATE sessions SET terminated_at = ?, termination_reason = 'admin_terminated'
               WHERE user_id = ? AND termination_reason = 'active'`
            ).run(now, emp.user_id);
          }
        }

        db.prepare(
          `INSERT INTO employment_history (employee_id, event_type, effective_date, details, previous_data_json, new_data_json, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          mapped.historyEvent,
          effDate,
          reason,
          JSON.stringify({ employment_status: emp.employment_status }),
          JSON.stringify({ employment_status: mapped.empStatus, action }),
          auth.userId,
          now
        );

        recordAudit(db, {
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
  router.post('/:id/reset-password', requireAuth, requireStrictAdmin, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { newPassword, mustChangePassword } = z
        .object({
          newPassword: z.string().min(8).max(200),
          mustChangePassword: z.boolean().optional().default(true),
        })
        .parse(req.body);
      const emp = db.prepare(`SELECT user_id, full_name, employee_code FROM employees WHERE id = ?`).get(id) as
        | { user_id: number | null; full_name: string; employee_code: string }
        | undefined;
      if (!emp?.user_id) {
        res.status(404).json({ error: 'Employee does not have a login account' });
        return;
      }

      const now = nowIso();
      const hash = hashPassword(newPassword);
      db.prepare(
        `UPDATE users SET password_hash = ?, must_change_password = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ?`
      ).run(hash, mustChangePassword ? 1 : 0, now, emp.user_id);

      db.prepare(
        `UPDATE sessions SET terminated_at = ?, termination_reason = 'password_reset'
         WHERE user_id = ? AND termination_reason = 'active'`
      ).run(now, emp.user_id);

      recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'user',
        entityId: emp.user_id,
        details: `Admin reset password for ${emp.full_name} (${emp.employee_code})`,
        ipAddress: req.ip || '',
      });

      notifyUser(db, {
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

  // Update individual onboarding checklist item
  router.put('/:id/onboarding/:itemId', requireAuth, requireStrictAdmin, (req, res, next) => {
    try {
      const empId = Number(req.params.id);
      const itemId = Number(req.params.itemId);
      const { isCompleted, notes } = z
        .object({
          isCompleted: z.boolean(),
          notes: z.string().max(1000).optional().default(''),
        })
        .parse(req.body);

      const now = nowIso();
      db.prepare(
        `UPDATE employee_onboarding_items
         SET is_completed = ?, completed_by_user_id = ?, completed_at = ?, notes = ?
         WHERE id = ? AND employee_id = ?`
      ).run(
        isCompleted ? 1 : 0,
        isCompleted ? req.auth!.userId : null,
        isCompleted ? now : null,
        notes,
        itemId,
        empId
      );

      // Recalculate overall onboarding status automatically if needed
      const counts = db
        .prepare(
          `SELECT COUNT(*) AS total, SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) AS done
           FROM employee_onboarding_items WHERE employee_id = ?`
        )
        .get(empId) as { total: number; done: number };
      const autoStatus =
        counts.total > 0 && counts.done === counts.total
          ? 'completed'
          : counts.done > 0
            ? 'in_progress'
            : 'pending';
      db.prepare(`UPDATE employees SET onboarding_status = ?, updated_at = ? WHERE id = ?`).run(
        autoStatus,
        now,
        empId
      );

      recordAudit(db, {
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

  // Super Admin ONLY permanent deletion (when legally appropriate & explicitly confirmed)
  router.delete('/:id', requireAuth, requireSuperAdmin, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { reason, confirmCode } = z
        .object({
          reason: z.string().trim().min(5),
          confirmCode: z.string().trim().min(1),
        })
        .parse(req.body);
      const emp = db.prepare(`SELECT * FROM employees WHERE id = ?`).get(id) as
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
        res.status(400).json({ error: 'Cannot permanently delete your own Super Admin account' });
        return;
      }

      withTransaction(db, () => {
        recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'EMPLOYEE_PERMANENTLY_DELETED',
          entityType: 'employee',
          entityId: id,
          details: `Permanently deleted employee ${emp.full_name} (${emp.employee_code})`,
          previousValue: emp,
          reason,
          ipAddress: req.ip || '',
        });
        db.prepare(`DELETE FROM employees WHERE id = ?`).run(id);
        if (emp.user_id) {
          db.prepare(`DELETE FROM users WHERE id = ?`).run(emp.user_id);
        }
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
