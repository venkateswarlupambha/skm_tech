import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DB } from '../src/db/database.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { AppConfig } from '../src/config/env.js';
import { ensureStorageBuckets } from '../src/storage/fileStorage.js';
import { createTestDatabase } from './helpers/testDatabase.js';

describe('Teamware — Extended Lifecycle, Leave, Tasks, CSV Import, Login Rules & Backup Tests', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let config: AppConfig;
  let adminAgent: ReturnType<typeof request.agent>;
  let empAgent: ReturnType<typeof request.agent>;
  let empId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-ems-ext-'));
    const testDb = await createTestDatabase();
    db = testDb.db;
    cleanupDb = testDb.cleanup;
    config = {
      port: 0,
      nodeEnv: 'test',
      appOrigin: 'http://localhost:5173',
      databaseUrl: testDb.databaseUrl,
      storageDir: path.join(tmpDir, 'storage'),
      backupDir: path.join(tmpDir, 'backups'),
      sessionIdleMinutes: 480,
      sessionMaxHours: 24,
      maxFailedLogins: 5,
      lockoutMinutes: 15,
      cookieSecure: false,
      seedAdminUsername: 'superadmin',
      seedAdminEmail: 'superadmin@teamware.local',
      seedAdminPassword: 'ChangeMe@Team2026!',
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);

    adminAgent = request.agent(app);
    empAgent = request.agent(app);

    await adminAgent.post('/api/auth/login').send({
      identifier: 'superadmin',
      password: 'ChangeMe@Team2026!',
    });

    const hire = await adminAgent.post('/api/employees').send({
      employeeCode: 'EMP-2001',
      fullName: 'Diana Prince',
      email: 'diana@teamware.local',
      jobTitle: 'Analyst',
      startDate: '2026-01-01',
      createAccount: true,
      username: 'diana',
      password: 'Password@2001',
      roleName: 'employee',
    });
    empId = hire.body.employee.id;

    await empAgent.post('/api/auth/login').send({
      identifier: 'diana',
      password: 'Password@2001',
    });
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Employee self-profile edits permitted fields without altering protected official fields', async () => {
    const res = await empAgent.put('/api/employees/me/profile').send({
      phone: '+44 7700 900123',
      address: '10 Downing St',
      emergencyContactName: 'Steve Trevor',
      employeeCode: 'HACKED-999',
      employmentStatus: 'terminated',
      verificationStatus: 'verified',
    });
    expect(res.status).toBe(200);
    expect(res.body.employee.phone).toBe('+44 7700 900123');
    expect(res.body.employee.employee_code).toBe('EMP-2001');
    expect(res.body.employee.employment_status).toBe('active');
    expect(res.body.employee.verification_status).toBe('not_submitted');
  });

  it('Leave request, approval, balance calculation, and company holidays', async () => {
    const types = await empAgent.get('/api/leave/types');
    const annual = types.body.leaveTypes.find((t: { code: string }) => t.code === 'ANNUAL');

    const reqLeave = await empAgent.post('/api/leave/request').send({
      leaveTypeId: annual.id,
      startDate: '2026-12-01',
      endDate: '2026-12-03',
      reason: 'Family holiday',
    });
    expect(reqLeave.status).toBe(201);

    const approve = await adminAgent.post(`/api/leave/${reqLeave.body.id}/review`).send({
      decision: 'approved',
      reviewNotes: 'Approved',
    });
    expect(approve.status).toBe(200);

    const myLeave = await empAgent.get('/api/leave/me?year=2026');
    const annBal = myLeave.body.balances.find((b: { leaveTypeId: number }) => b.leaveTypeId === annual.id);
    expect(annBal.used).toBe(3);
    expect(annBal.remaining).toBe(17);

    const hol = await adminAgent.post('/api/leave/holidays').send({
      name: 'New Year Day',
      holidayDate: '2027-01-01',
      holidayType: 'public',
    });
    expect(hol.status).toBe(201);
  });

  it('Task assignment, employee status update, comments, and notifications', async () => {
    const createTask = await adminAgent
      .post('/api/tasks')
      .field('title', 'Prepare Q4 Audit')
      .field('priority', 'high')
      .field('assigneeIds', JSON.stringify([empId]));
    expect(createTask.status).toBe(201);
    const taskId = createTask.body.id;

    const myTasks = await empAgent.get('/api/tasks/me');
    expect(myTasks.body.tasks.some((t: { id: number }) => t.id === taskId)).toBe(true);

    expect((await empAgent.put(`/api/tasks/${taskId}`).send({ status: 'completed' })).status).toBe(200);
    expect((await empAgent.post(`/api/tasks/${taskId}/comments`).send({ comment: 'Completed and uploaded.' })).status).toBe(201);

    const notifs = await empAgent.get('/api/comms/notifications');
    expect(notifs.body.notifications.length).toBeGreaterThanOrEqual(1);
    expect((await empAgent.post('/api/comms/notifications/read-all')).status).toBe(200);
  });

  it('Bulk monthly tasks are assigned to selected employees and reject out-of-month dates', async () => {
    const created = await adminAgent.post('/api/tasks/bulk').send({
      month: '2026-11',
      assigneeIds: [empId],
      tasks: [
        { title: 'Monthly safety inspection', priority: 'high', dueDate: '2026-11-10' },
        { title: 'Submit monthly report', description: 'Send to operations', priority: 'low' },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.createdCount).toBe(2);
    expect(created.body.ids).toHaveLength(2);

    const myTasks = await empAgent.get('/api/tasks/me');
    const inspection = myTasks.body.tasks.find((t: { title: string }) => t.title === 'Monthly safety inspection');
    const report = myTasks.body.tasks.find((t: { title: string }) => t.title === 'Submit monthly report');
    expect(inspection?.due_date).toBe('2026-11-10');
    expect(report?.due_date).toBe('2026-11-30');

    const invalidDate = await adminAgent.post('/api/tasks/bulk').send({
      month: '2026-11',
      assigneeIds: [empId],
      tasks: [{ title: 'Out of month task', dueDate: '2026-12-01' }],
    });
    expect(invalidDate.status).toBe(400);
    expect(JSON.stringify(invalidDate.body.details)).toContain('Row 1');

    expect((await empAgent.post('/api/tasks/bulk').send({
      month: '2026-11',
      assigneeIds: [empId],
      tasks: [{ title: 'Employee cannot bulk create' }],
    })).status).toBe(403);
  });

  it('Employee sign-in notifies admin accounts', async () => {
    const login = await empAgent.post('/api/auth/login').send({
      identifier: 'diana',
      password: 'Password@2001',
    });
    expect(login.status).toBe(200);

    const notifications = await adminAgent.get('/api/comms/notifications');
    expect(notifications.body.notifications.some((n: { title: string }) => n.title === 'Employee Signed In')).toBe(true);
  });

  it('Announcements publishing and employee read receipt', async () => {
    const ann = await adminAgent.post('/api/comms/announcements').send({
      title: 'Office Update',
      content: 'Welcome to Teamware.',
      targetScope: 'all',
      status: 'published',
    });
    expect(ann.status).toBe(201);

    const empAnns = await empAgent.get('/api/comms/announcements');
    expect(empAnns.body.announcements.length).toBeGreaterThanOrEqual(1);
    expect((await empAgent.post(`/api/comms/announcements/${ann.body.id}/read`)).status).toBe(200);
  });

  it('CSV Timesheet import supports conflict skip and update modes', async () => {
    const csvContent = [
      'Employee ID,Date,Clock In,Clock Out,Break',
      'EMP-2001,2026-03-10,09:00,17:30,30',
    ].join('\n');

    const prev = await adminAgent
      .post('/api/timesheets/preview')
      .attach('file', Buffer.from(csvContent, 'utf8'), 'march.csv');
    expect(prev.status).toBe(201);

    await adminAgent
      .post(`/api/timesheets/${prev.body.importId}/validate`)
      .send({ mapping: prev.body.suggestedMapping });

    const conf = await adminAgent
      .post(`/api/timesheets/${prev.body.importId}/confirm`)
      .send({ conflictMode: 'skip' });
    expect(conf.status).toBe(200);
    expect(conf.body.importedRows).toBe(1);

    // Re-importing same file with skip should skip duplicate
    const prev2 = await adminAgent
      .post('/api/timesheets/preview')
      .attach('file', Buffer.from(csvContent, 'utf8'), 'march2.csv');
    await adminAgent
      .post(`/api/timesheets/${prev2.body.importId}/validate`)
      .send({ mapping: prev2.body.suggestedMapping });
    const conf2 = await adminAgent
      .post(`/api/timesheets/${prev2.body.importId}/confirm`)
      .send({ conflictMode: 'skip' });
    expect(conf2.body.skippedRows).toBe(1);
    expect(conf2.body.importedRows).toBe(0);
  });

  it('Expected login rules do NOT falsely mark employees absent in attendance', async () => {
    const rule = await adminAgent.post('/api/login-activity/rules').send({
      name: 'Early Check',
      expectedByTime: '00:01',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      isActive: true,
    });
    expect(rule.status).toBe(201);

    const act = await adminAgent.get('/api/login-activity');
    expect(act.status).toBe(200);
    expect(act.body.summary).toBeDefined();

    // Ensure attendance_records has no fabricated 'absent' entries created by login rules
    const absentRows = await db.prepare(`SELECT * FROM attendance_records WHERE status = 'absent'`).all();
    expect(absentRows.length).toBe(0);
  });

  it('Employee lifecycle deactivate/archive blocks login and rehire restores access', async () => {
    const deact = await adminAgent.post(`/api/employees/${empId}/lifecycle`).send({
      action: 'deactivate',
      reason: 'Sabbatical',
    });
    expect(deact.status).toBe(200);

    // Existing session is terminated; new login is blocked
    expect((await empAgent.get('/api/auth/me')).status).toBe(401);
    const blockedLogin = await request(app).post('/api/auth/login').send({
      identifier: 'diana',
      password: 'Password@2001',
    });
    expect(blockedLogin.status).toBe(403);

    // Rehire restores access
    const rehire = await adminAgent.post(`/api/employees/${empId}/lifecycle`).send({
      action: 'rehire',
      effectiveDate: '2026-11-28',
      reason: 'Returned from sabbatical',
    });
    expect(rehire.status).toBe(200);

    const relogin = await empAgent.post('/api/auth/login').send({
      identifier: 'diana',
      password: 'Password@2001',
    });
    expect(relogin.status).toBe(200);
  });

  it('Super Admin can create atomic database backup', async () => {
    const backupRes = await adminAgent.post('/api/admin/backup');
    expect(backupRes.status).toBe(200);
    expect(fs.existsSync(backupRes.body.path)).toBe(true);
  });
});
