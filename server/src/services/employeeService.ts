import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { hashPassword } from '../utils/crypto.js';
import { recordAudit } from './auditService.js';

export const createEmployeeSchema = z.object({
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
  adminNotes: z.string().max(2000).optional().default(''),
  createAccount: z.boolean().default(true),
  username: z.string().trim().min(3).max(80).optional(),
  password: z.string().min(8).max(200).optional(),
  roleName: z.enum(['admin', 'manager', 'employee']).default('employee'),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

/**
 * Creates an employee (and optionally a login account), applies the onboarding
 * checklist templates, and records history + audit. Shared by the Employees
 * route and the Hiring "convert candidate to employee" flow.
 */
export async function createEmployeeRecord(
  db: DB,
  data: CreateEmployeeInput,
  actorUserId: number,
  ipAddress: string
): Promise<number> {
  const now = nowIso();
  return withTransaction(db, async (tx) => {
    let userId: number | null = null;
    if (data.createAccount && data.username && data.password) {
      const role = await tx.prepare(`SELECT id FROM roles WHERE name = ?`).get(data.roleName) as
        | { id: number }
        | undefined;
      if (!role) throw new Error('Invalid role');

      const passwordHash = hashPassword(data.password);
      const uRes = await tx
    .prepare(
          `INSERT INTO users (username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', TRUE, ?, ?)`
        )
        .run(data.username, data.email, passwordHash, role.id, now, now);
      userId = Number(uRes.lastInsertRowid);
    }

    const nextSeq =
      (await tx.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM employees`).get() as { n: number }).n;
    const empCode = data.employeeCode || `SKM-${String(nextSeq).padStart(4, '0')}`;

    const eRes = await tx
    .prepare(
        `INSERT INTO employees (
          user_id, employee_code, full_name, email, phone, address,
          emergency_contact_name, emergency_contact_phone, emergency_contact_relation,
          ni_number, share_code, passport_number, passport_expiry_date, right_to_work_status, visa_type, visa_expiry_date,
          department_id, job_title, manager_employee_id, employment_type, employment_status,
          start_date, end_date, onboarding_status, verification_status, admin_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 'not_submitted', ?, ?, ?)`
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
        data.onboardingStatus,
        data.adminNotes,
        now,
        now
      );
    const newEmpId = Number(eRes.lastInsertRowid);

    // Generate onboarding checklist items from active templates
    const templates = await tx
    .prepare(`SELECT * FROM onboarding_checklist_templates WHERE is_active = TRUE ORDER BY sort_order ASC, id ASC`)
      .all() as { id: number; title: string; description: string; is_required: number; sort_order: number }[];
    const insertOb = tx.prepare(
      `INSERT INTO employee_onboarding_items (employee_id, template_id, title, description, is_required, is_completed, sort_order)
       VALUES (?, ?, ?, ?, ?, FALSE, ?)`
    );
    for (const tpl of templates) {
      await insertOb.run(newEmpId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
    }

    await tx.prepare(
      `INSERT INTO employment_history (employee_id, event_type, effective_date, details, new_data_json, actor_user_id, created_at)
       VALUES (?, 'hired', ?, ?, ?, ?, ?)`
    ).run(
      newEmpId,
      data.startDate,
      `Hired as ${data.jobTitle || 'Employee'} (${empCode})`,
      JSON.stringify({ employeeCode: empCode, departmentId: data.departmentId, roleName: data.roleName }),
      actorUserId,
      now
    );

    await recordAudit(tx, {
      actorUserId: actorUserId,
      action: 'EMPLOYEE_HIRED',
      entityType: 'employee',
      entityId: newEmpId,
      details: `Hired employee ${data.fullName} (${empCode})`,
      newValue: { employeeCode: empCode, email: data.email, roleName: data.roleName },
      ipAddress: ipAddress,
    });

    return newEmpId;
  });
}
