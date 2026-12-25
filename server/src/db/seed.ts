import { DB, withTransaction } from '../db/database.js';
import { runWithRlsBypass } from './tenantContext.js';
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
  'hiring',
  'imports',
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
  brand_color: '#2563eb',
  company_email: '',
  company_phone: '',
  company_address: '',
  company_website: '',
  country: 'United Kingdom',
  currency: 'GBP',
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
  require_two_factor_admins: false,
  // Automatic daily expiry/probation/interview reminders (Phase 10).
  daily_reminders_enabled: true,
  reminder_lead_days: 90,
  // Settings Centre feature toggles (Phase 11): missing keys default ON.
  feature_toggles: {},
};


/**
 * Seed one company's UK defaults: departments, shift/leave types, document
 * categories, onboarding templates, England & Wales bank holidays and
 * per-company settings. Used for the default company at boot and for every
 * new company created via owner self-signup. Idempotent per company.
 */
export async function seedCompanyDefaults(
  db: DB,
  companyId: number,
  opts: { companyName?: string; brandColor?: string; companyEmail?: string } = {}
): Promise<void> {
  const ts = nowIso();
  // 4. Default Departments
  const depts = [
    { name: 'Administration', code: 'ADMIN', description: 'Executive and system administration' },
    { name: 'Engineering', code: 'ENG', description: 'Software engineering and technical operations' },
    { name: 'Operations', code: 'OPS', description: 'Business and shift operations' },
    { name: 'Human Resources', code: 'HR', description: 'People operations, hiring and compliance' },
    { name: 'Finance', code: 'FIN', description: 'Payroll, accounting and finance' },
  ];
  const insertDept = await db.prepare(
    `INSERT INTO departments (company_id, name, code, description, is_active, created_at) VALUES (?, ?, ?, ?, TRUE, ?) ON CONFLICT (company_id, name) DO NOTHING`
  );
  for (const d of depts) {
    await insertDept.run(companyId, d.name, d.code, d.description, ts);
  }

  // 5. Default Shift Types (General Shift is default)
  const shiftTypes = [
    { name: 'General Shift', start: '09:00', end: '18:00', brk: 60, color: '#2563eb', desc: 'Standard daytime general shift', def: 1 },
    { name: 'Morning Shift', start: '06:00', end: '14:00', brk: 30, color: '#059669', desc: 'Early morning operational shift', def: 0 },
    { name: 'Afternoon Shift', start: '14:00', end: '22:00', brk: 30, color: '#d97706', desc: 'Afternoon operational shift', def: 0 },
    { name: 'Evening Shift', start: '16:00', end: '00:00', brk: 45, color: '#7c3aed', desc: 'Evening shift ending at midnight', def: 0 },
    { name: 'Night Shift', start: '22:00', end: '06:00', brk: 45, color: '#1e293b', desc: 'Overnight shift crossing midnight', def: 0 },
  ];
  const insertShiftType = await db.prepare(
    `INSERT INTO shift_types (company_id, name, start_time, end_time, break_minutes, color, description, is_default, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?) ON CONFLICT (company_id, name) DO NOTHING`
  );
  for (const st of shiftTypes) {
    await insertShiftType.run(companyId, st.name, st.start, st.end, st.brk, st.color, st.desc, st.def, ts);
  }

  // 6. Default Leave Types
  const leaveTypes = [
    { name: 'Annual Leave', code: 'ANNUAL', allowance: 20, paid: 1 },
    { name: 'Sick Leave', code: 'SICK', allowance: 10, paid: 1 },
    { name: 'Unpaid Leave', code: 'UNPAID', allowance: 30, paid: 0 },
    { name: 'Personal Leave', code: 'PERSONAL', allowance: 5, paid: 1 },
  ];
  const insertLeaveType = await db.prepare(
    `INSERT INTO leave_types (company_id, name, code, default_annual_allowance, is_paid, requires_approval, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, TRUE, TRUE, ?) ON CONFLICT (company_id, code) DO NOTHING`
  );
  for (const lt of leaveTypes) {
    await insertLeaveType.run(companyId, lt.name, lt.code, lt.allowance, lt.paid, ts);
  }

  // 7. Default Document Categories
  const docCategories = [
    { name: 'Right to Work', desc: 'UK right-to-work checks, share codes and visa evidence', verif: 1 },
    { name: 'Identity Proof', desc: 'Government-issued identification documents', verif: 1 },
    { name: 'Address Proof', desc: 'Proof of residential address', verif: 1 },
    { name: 'Employment Contract', desc: 'Signed offer letters and employment contracts', verif: 0 },
    { name: 'Tax & Payroll', desc: 'Tax forms and payroll compliance documents', verif: 1 },
    { name: 'Certificates', desc: 'Academic and professional certifications', verif: 1 },
    { name: 'Company Policy', desc: 'Company handbooks and policies', verif: 0 },
    { name: 'Other', desc: 'General employment documents', verif: 0 },
  ];
  const insertDocCat = await db.prepare(
    `INSERT INTO document_categories (company_id, name, description, requires_verification, is_active, created_at)
     VALUES (?, ?, ?, ?, TRUE, ?) ON CONFLICT (company_id, name) DO NOTHING`
  );
  for (const dc of docCategories) {
    await insertDocCat.run(companyId, dc.name, dc.desc, dc.verif, ts);
  }

  // 8. Default Onboarding Checklist Templates (only if empty)
  const templateCnt = (await db.prepare(`SELECT COUNT(*) AS cnt FROM onboarding_checklist_templates WHERE company_id = ?`).get(companyId) as { cnt: number }).cnt;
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
    const insertTpl = await db.prepare(
      `INSERT INTO onboarding_checklist_templates (company_id, title, description, sort_order, is_required, is_active, created_at)
       VALUES (?, ?, '', ?, TRUE, TRUE, ?)`
    );
    for (let idx = 0; idx < checklistItems.length; idx++) { const title = checklistItems[idx];
      await insertTpl.run(companyId, title, idx + 1, ts);
    }
  }

  // 8b. UK bank holidays (England & Wales) for the current and next two
  // years, so leave/calendar work out of the box for UK companies.
  // Scotland/NI differ — admins can edit holidays in Leave & Holidays.
  {
    const easterSunday = (year: number): Date => {
      const a = year % 19, b = Math.floor(year / 100), c = year % 100;
      const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
      const g = Math.floor((b - f + 1) / 3);
      const h = (19 * a + b - d - g + 15) % 30;
      const i = Math.floor(c / 4), k = c % 4;
      const l = (32 + 2 * e + 2 * i - h - k) % 7;
      const m = Math.floor((a + 11 * h + 22 * l) / 451);
      const month = Math.floor((h + l - 7 * m + 114) / 31);
      const day = ((h + l - 7 * m + 114) % 31) + 1;
      return new Date(Date.UTC(year, month - 1, day));
    };
    const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
    const addDays = (dt: Date, n: number) => new Date(dt.getTime() + n * 86400000);
    const weekday = (year: number, month: number, dow: number, which: 'first' | 'last') => {
      if (which === 'first') {
        const dt = new Date(Date.UTC(year, month, 1));
        while (dt.getUTCDay() !== dow) dt.setUTCDate(dt.getUTCDate() + 1);
        return dt;
      }
      const dt = new Date(Date.UTC(year, month + 1, 0));
      while (dt.getUTCDay() !== dow) dt.setUTCDate(dt.getUTCDate() - 1);
      return dt;
    };
    const substitute = (dt: Date) => {
      // Weekend bank holidays move to the next Monday (Tue if Mon is taken by Boxing Day rule)
      const d = new Date(dt);
      if (d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 2);
      else if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
      return d;
    };
    const thisYear = new Date().getUTCFullYear();
    for (let year = thisYear; year <= thisYear + 2; year++) {
      const easter = easterSunday(year);
      const christmas = substitute(new Date(Date.UTC(year, 11, 25)));
      let boxing = substitute(new Date(Date.UTC(year, 11, 26)));
      if (boxing.getTime() === christmas.getTime()) boxing = addDays(boxing, 1);
      const bankHolidays: Array<[string, Date]> = [
        ["New Year's Day", substitute(new Date(Date.UTC(year, 0, 1)))],
        ['Good Friday', addDays(easter, -2)],
        ['Easter Monday', addDays(easter, 1)],
        ['Early May bank holiday', weekday(year, 4, 1, 'first')],
        ['Spring bank holiday', weekday(year, 4, 1, 'last')],
        ['Summer bank holiday', weekday(year, 7, 1, 'last')],
        ['Christmas Day', christmas],
        ['Boxing Day', boxing],
      ];
      for (const [name, date] of bankHolidays) {
        const exists = await db.prepare(
          `SELECT id FROM holidays WHERE company_id = ? AND name = ? AND holiday_date = ? AND holiday_type = 'public'`
        ).get(companyId, name, fmt(date));
        if (!exists) {
          await db.prepare(
            `INSERT INTO holidays (company_id, name, holiday_date, holiday_type, description, created_at)
             VALUES (?, ?, ?, 'public', 'UK bank holiday (England & Wales)', ?)`
          ).run(companyId, name, fmt(date), ts);
        }
      }
    }
  }

  // 9. Default Application Settings
  const insertSetting = await db.prepare(
    `INSERT INTO app_settings (company_id, key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (company_id, key) DO NOTHING`
  );
  const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (opts.companyName) settings.company_name = opts.companyName;
  if (opts.brandColor) settings.brand_color = opts.brandColor;
  if (opts.companyEmail) settings.company_email = opts.companyEmail;
  for (const [k, v] of Object.entries(settings)) {
    await insertSetting.run(companyId, k, JSON.stringify(v), ts);
  }

}

export async function seedDatabase(db: DB, config: AppConfig): Promise<void> {
  // Seeding is a system/bootstrap job: explicit allowlisted RLS bypass.
  return runWithRlsBypass('database seed (system bootstrap)', () => seedDatabaseInner(db, config));
}

async function seedDatabaseInner(db: DB, config: AppConfig): Promise<void> {
  const ts = nowIso();

  await withTransaction(db, async (db) => {
    // 1. Roles
    const rolesData = [
      { name: 'owner', display_name: 'Owner', description: 'Company owner: full access plus company and billing management.' },
      { name: 'admin', display_name: 'Admin', description: 'Full system and operational management.' },
      { name: 'manager', display_name: 'Manager', description: 'Restricted operational access for assigned department/team.' },
      { name: 'employee', display_name: 'Employee', description: 'Access to authorised personal records and self-service portal.' },
    ];
    const insertRole = await db.prepare(
      `INSERT INTO roles (name, display_name, description, is_system, created_at) VALUES (?, ?, ?, TRUE, ?) ON CONFLICT (name) DO NOTHING`
    );
    for (const r of rolesData) {
      await insertRole.run(r.name, r.display_name, r.description, ts);
    }

    // 2. Permissions
    const insertPerm = await db.prepare(
      `INSERT INTO permissions (resource, action, description) VALUES (?, ?, ?) ON CONFLICT (resource, action) DO NOTHING`
    );
    for (const resource of RESOURCES) {
      for (const action of ACTIONS) {
        await insertPerm.run(resource, action, `${action} ${resource}`);
      }
    }

    // 3. Assign role permissions if role_permissions is empty
    const existingRpCount = (await db.prepare(`SELECT COUNT(*) AS cnt FROM role_permissions`).get() as { cnt: number }).cnt;
    if (existingRpCount === 0) {
      const roles = await db.prepare(`SELECT id, name FROM roles`).all() as { id: number; name: string }[];
      const perms = await db.prepare(`SELECT id, resource, action FROM permissions`).all() as { id: number; resource: string; action: string }[];
      const insertRp = await db.prepare(`INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?) ON CONFLICT (role_id, permission_id) DO NOTHING`);

      for (const role of roles) {
        for (const perm of perms) {
          if (role.name === 'admin' || role.name === 'owner') {
            await insertRp.run(role.id, perm.id);
          } else if (role.name === 'manager') {
            const managerResources = new Set([
              'dashboard', 'employees', 'onboarding', 'attendance', 'login_activity',
              'calendar', 'shifts', 'leave', 'holidays', 'tasks', 'documents',
              'notifications', 'support', 'announcements', 'reports', 'hiring',
            ]);
            const managerActions = new Set(['view', 'create', 'edit', 'approve', 'reject', 'assign', 'download', 'export']);
            if (managerResources.has(perm.resource) && managerActions.has(perm.action)) {
              await insertRp.run(role.id, perm.id);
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
              await insertRp.run(role.id, perm.id);
            }
          }
        }
      }
    }

    // Owner role (Phase 3) always holds every permission, including on
    // databases seeded before the role existed.
    {
      const ownerRole = await db.prepare(`SELECT id FROM roles WHERE name = 'owner'`).get() as { id: number } | undefined;
      if (ownerRole) {
        const perms = await db.prepare(`SELECT id FROM permissions`).all() as { id: number }[];
        const insertRp = await db.prepare(`INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?) ON CONFLICT (role_id, permission_id) DO NOTHING`);
        for (const perm of perms) await insertRp.run(ownerRole.id, perm.id);
      }
    }

    // Default company (created by the Phase 3 migration; create here too so
    // seedDatabase also works standalone).
    let defaultCompany = await db.prepare(`SELECT id, name FROM companies ORDER BY id ASC LIMIT 1`).get() as { id: number; name: string } | undefined;
    if (!defaultCompany) {
      const res = await db.prepare(
        `INSERT INTO companies (name, slug, status, plan, employee_limit, brand_color, logo_path, subscription_status, created_at, updated_at)
         VALUES ('SKM TECH', 'skm-tech', 'active', 'business', NULL, '#2563eb', '', 'active', ?, ?)`
      ).run(ts, ts);
      defaultCompany = { id: Number(res.lastInsertRowid), name: 'SKM TECH' };
    }
    const companyId = defaultCompany.id;

    await seedCompanyDefaults(db, companyId);

    // 10. Initial Admin Account (only if no users exist yet)
    const userCnt = (await db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number }).cnt;
    if (userCnt === 0) {
      if (!config.seedAdminPassword || config.seedAdminPassword.length < 10) {
        throw new Error('SEED_ADMIN_PASSWORD (min 10 characters) must be set in .env before first run');
      }
      const adminRole = await db.prepare(`SELECT id FROM roles WHERE name = 'admin'`).get() as { id: number };
      const adminDept = await db.prepare(`SELECT id FROM departments WHERE code = 'ADMIN' AND company_id = ?`).get(companyId) as { id: number } | undefined;
      const passwordHash = hashPassword(config.seedAdminPassword);

      const userRes = await db.prepare(
        `INSERT INTO users (company_id, username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', FALSE, ?, ?)`
      ).run(
        companyId,
        config.seedAdminUsername,
        config.seedAdminEmail,
        passwordHash,
        adminRole.id,
        ts,
        ts
      );
      const userId = Number(userRes.lastInsertRowid);

      await db.prepare(
        `INSERT INTO employees (company_id, user_id, employee_code, full_name, email, department_id, job_title, employment_type, employment_status, start_date, onboarding_status, verification_status, created_at, updated_at)
         VALUES (?, ?, 'SKM-0001', 'System Administrator', ?, ?, 'Administrator', 'full_time', 'active', ?, 'completed', 'verified', ?, ?)`
      ).run(companyId, userId, config.seedAdminEmail, adminDept?.id ?? null, ts.slice(0, 10), ts, ts);
    }
  });
}

// Allow running directly via `npm run db:seed`
if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    const { loadConfig } = await import('../config/env.js');
    const { createDatabase, initializeDatabase } = await import('./database.js');
    const config = loadConfig();
    if (!config.databaseUrl) throw new Error('DATABASE_URL required');
    const db = createDatabase(config.databaseUrl);
    await initializeDatabase(db);
    await seedDatabase(db, config);
    console.log('Database seeded successfully (Supabase Postgres)');
    await db.close();
  })().catch((err) => { console.error(err); process.exit(1); });
}
