import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { hashPassword } from '../utils/crypto.js';

export const RESOURCES = [
  'dashboard',
  'employees',
  'onboarding',
  'attendance',
  'login_activity',
  'calendar',
  'shifts',
  'timesheets',
  'leave',
  'holidays',
  'tasks',
  'documents',
  'verification',
  'payslips',
  'notifications',
  'support',
  'announcements',
  'reports',
  'audit_logs',
  'settings',
  'roles',
] as const;

export const ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'upload',
  'download',
  'export',
  'import',
  'assign',
  'manage',
] as const;

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  company_name: 'SKM TECH PVT LTD',
  company_logo_path: '',
  timezone: 'Europe/London',
  date_format: 'DD/MM/YYYY',
  time_format: '24h',
  week_start_day: 'monday',
  attendance_grace_minutes: 10,
  early_departure_grace_minutes: 10,
  min_rest_hours_between_shifts: 11,
  allow_employee_payslip_upload: false,
  allow_employee_profile_name_edit: false,
  default_annual_leave_days: 20,
  task_priorities: ['low', 'medium', 'high', 'urgent'],
  support_categories: ['General', 'Payroll & Payslips', 'Attendance & Rota', 'Leave & Holidays', 'Documents & Verification', 'IT & Access'],
  calendar_min_year: 2000,
  calendar_max_year: 2100,
  verification_require_notes_on_reject: true,
  report_default_format: 'csv',
  session_idle_minutes: 480,
  max_failed_logins: 5,
  lockout_minutes: 15,
};

export function seedDatabase(db: DB, config: AppConfig): void {
  const ts = nowIso();

  withTransaction(db, () => {
    // 1. Roles
    const rolesData = [
      { name: 'super_admin', display_name: 'Super Admin', description: 'Full control over system, security, roles, permissions and operations.' },
      { name: 'admin', display_name: 'Admin', description: 'Full authorised operational management.' },
      { name: 'manager', display_name: 'Manager', description: 'Restricted operational access for assigned department/team.' },
      { name: 'employee', display_name: 'Employee', description: 'Access to authorised personal records and self-service portal.' },
    ];
    const insertRole = db.prepare(
      `INSERT OR IGNORE INTO roles (name, display_name, description, is_system, created_at) VALUES (?, ?, ?, 1, ?)`
    );
    for (const r of rolesData) {
      insertRole.run(r.name, r.display_name, r.description, ts);
    }

    // 2. Permissions
    const insertPerm = db.prepare(
      `INSERT OR IGNORE INTO permissions (resource, action, description) VALUES (?, ?, ?)`
    );
    for (const resource of RESOURCES) {
      for (const action of ACTIONS) {
        insertPerm.run(resource, action, `${action} ${resource}`);
      }
    }

    // 3. Assign role permissions if role_permissions is empty
    const existingRpCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM role_permissions`).get() as { cnt: number }).cnt;
    if (existingRpCount === 0) {
      const roles = db.prepare(`SELECT id, name FROM roles`).all() as { id: number; name: string }[];
      const perms = db.prepare(`SELECT id, resource, action FROM permissions`).all() as { id: number; resource: string; action: string }[];
      const insertRp = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);

      for (const role of roles) {
        for (const perm of perms) {
          if (role.name === 'super_admin') {
            insertRp.run(role.id, perm.id);
          } else if (role.name === 'admin') {
            // Admin has full operational management except deleting roles/permanent system destructive actions if restricted
            if (!(perm.resource === 'roles' && perm.action === 'delete')) {
              insertRp.run(role.id, perm.id);
            }
          } else if (role.name === 'manager') {
            const managerResources = new Set([
              'dashboard', 'employees', 'onboarding', 'attendance', 'login_activity',
              'calendar', 'shifts', 'leave', 'holidays', 'tasks', 'documents',
              'notifications', 'support', 'announcements', 'reports',
            ]);
            const managerActions = new Set(['view', 'create', 'edit', 'approve', 'reject', 'assign', 'download', 'export']);
            if (managerResources.has(perm.resource) && managerActions.has(perm.action)) {
              insertRp.run(role.id, perm.id);
            }
          } else if (role.name === 'employee') {
            const employeeAllowed: Record<string, string[]> = {
              dashboard: ['view'],
              attendance: ['view', 'create'],
              login_activity: ['view'],
              calendar: ['view'],
              shifts: ['view', 'create'],
              leave: ['view', 'create'],
              holidays: ['view'],
              tasks: ['view', 'edit', 'upload'],
              documents: ['view', 'upload', 'download'],
              payslips: ['view', 'download', 'upload'],
              notifications: ['view', 'edit'],
              support: ['view', 'create', 'upload', 'download'],
              announcements: ['view'],
            };
            if (employeeAllowed[perm.resource]?.includes(perm.action)) {
              insertRp.run(role.id, perm.id);
            }
          }
        }
      }
    }

    // 4. Default Departments
    const depts = [
      { name: 'Administration', code: 'ADMIN', description: 'Executive and system administration' },
      { name: 'Engineering', code: 'ENG', description: 'Software engineering and technical operations' },
      { name: 'Operations', code: 'OPS', description: 'Business and shift operations' },
      { name: 'Human Resources', code: 'HR', description: 'People operations, hiring and compliance' },
      { name: 'Finance', code: 'FIN', description: 'Payroll, accounting and finance' },
    ];
    const insertDept = db.prepare(
      `INSERT OR IGNORE INTO departments (name, code, description, is_active, created_at) VALUES (?, ?, ?, 1, ?)`
    );
    for (const d of depts) {
      insertDept.run(d.name, d.code, d.description, ts);
    }

    // 5. Default Shift Types (General Shift is default)
    const shiftTypes = [
      { name: 'General Shift', start: '09:00', end: '18:00', brk: 60, color: '#2563eb', desc: 'Standard daytime general shift', def: 1 },
      { name: 'Morning Shift', start: '06:00', end: '14:00', brk: 30, color: '#059669', desc: 'Early morning operational shift', def: 0 },
      { name: 'Afternoon Shift', start: '14:00', end: '22:00', brk: 30, color: '#d97706', desc: 'Afternoon operational shift', def: 0 },
      { name: 'Evening Shift', start: '16:00', end: '00:00', brk: 45, color: '#7c3aed', desc: 'Evening shift ending at midnight', def: 0 },
      { name: 'Night Shift', start: '22:00', end: '06:00', brk: 45, color: '#1e293b', desc: 'Overnight shift crossing midnight', def: 0 },
    ];
    const insertShiftType = db.prepare(
      `INSERT OR IGNORE INTO shift_types (name, start_time, end_time, break_minutes, color, description, is_default, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    for (const st of shiftTypes) {
      insertShiftType.run(st.name, st.start, st.end, st.brk, st.color, st.desc, st.def, ts);
    }

    // 6. Default Leave Types
    const leaveTypes = [
      { name: 'Annual Leave', code: 'ANNUAL', allowance: 20, paid: 1 },
      { name: 'Sick Leave', code: 'SICK', allowance: 10, paid: 1 },
      { name: 'Unpaid Leave', code: 'UNPAID', allowance: 30, paid: 0 },
      { name: 'Personal Leave', code: 'PERSONAL', allowance: 5, paid: 1 },
    ];
    const insertLeaveType = db.prepare(
      `INSERT OR IGNORE INTO leave_types (name, code, default_annual_allowance, is_paid, requires_approval, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?)`
    );
    for (const lt of leaveTypes) {
      insertLeaveType.run(lt.name, lt.code, lt.allowance, lt.paid, ts);
    }

    // 7. Default Document Categories
    const docCategories = [
      { name: 'Identity Proof', desc: 'Government-issued identification documents', verif: 1 },
      { name: 'Address Proof', desc: 'Proof of residential address', verif: 1 },
      { name: 'Employment Contract', desc: 'Signed offer letters and employment contracts', verif: 0 },
      { name: 'Tax & Payroll', desc: 'Tax forms and payroll compliance documents', verif: 1 },
      { name: 'Certificates', desc: 'Academic and professional certifications', verif: 1 },
      { name: 'Company Policy', desc: 'Company handbooks and policies', verif: 0 },
      { name: 'Other', desc: 'General employment documents', verif: 0 },
    ];
    const insertDocCat = db.prepare(
      `INSERT OR IGNORE INTO document_categories (name, description, requires_verification, is_active, created_at)
       VALUES (?, ?, ?, 1, ?)`
    );
    for (const dc of docCategories) {
      insertDocCat.run(dc.name, dc.desc, dc.verif, ts);
    }

    // 8. Default Onboarding Checklist Templates (only if empty)
    const templateCnt = (db.prepare(`SELECT COUNT(*) AS cnt FROM onboarding_checklist_templates`).get() as { cnt: number }).cnt;
    if (templateCnt === 0) {
      const checklistItems = [
        'Employee profile completed',
        'Employment documentation received',
        'Supporting documents uploaded',
        'Supporting documents reviewed',
        'Official verification completed if required',
        'Account created',
        'Initial credentials assigned',
        'Documents approved',
        'Tasks assigned',
        'Onboarding completed',
      ];
      const insertTpl = db.prepare(
        `INSERT INTO onboarding_checklist_templates (title, description, sort_order, is_required, is_active, created_at)
         VALUES (?, '', ?, 1, 1, ?)`
      );
      checklistItems.forEach((title, idx) => {
        insertTpl.run(title, idx + 1, ts);
      });
    }

    // 9. Default Application Settings
    const insertSetting = db.prepare(
      `INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`
    );
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      insertSetting.run(k, JSON.stringify(v), ts);
    }

    // 10. Initial Super Admin Account (only if no users exist yet)
    const userCnt = (db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number }).cnt;
    if (userCnt === 0) {
      const superRole = db.prepare(`SELECT id FROM roles WHERE name = 'super_admin'`).get() as { id: number };
      const adminDept = db.prepare(`SELECT id FROM departments WHERE code = 'ADMIN'`).get() as { id: number } | undefined;
      const passwordHash = hashPassword(config.seedSuperAdminPassword);

      const userRes = db.prepare(
        `INSERT INTO users (username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', 0, ?, ?)`
      ).run(
        config.seedSuperAdminUsername,
        config.seedSuperAdminEmail,
        passwordHash,
        superRole.id,
        ts,
        ts
      );
      const userId = Number(userRes.lastInsertRowid);

      db.prepare(
        `INSERT INTO employees (user_id, employee_code, full_name, email, department_id, job_title, employment_type, employment_status, start_date, onboarding_status, verification_status, created_at, updated_at)
         VALUES (?, 'SKM-0001', 'System Super Admin', ?, ?, 'Super Administrator', 'full_time', 'active', ?, 'completed', 'verified', ?, ?)`
      ).run(userId, config.seedSuperAdminEmail, adminDept?.id ?? null, ts.slice(0, 10), ts, ts);
    }
  });
}

// Allow running directly via `npm run db:seed`
if (import.meta.url === `file://${process.argv[1]}`) {
  import('../config/env.js').then(({ loadConfig }) => {
    import('./database.js').then(({ createDatabase }) => {
      const config = loadConfig();
      const db = createDatabase(config.dbPath);
      seedDatabase(db, config);
      console.log(`Database seeded successfully at ${config.dbPath}`);
      db.close();
    });
  });
}
