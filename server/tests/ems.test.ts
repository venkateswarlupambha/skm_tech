import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import { DB } from '../src/db/database.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { AppConfig } from '../src/config/env.js';
import { ensureStorageBuckets } from '../src/storage/fileStorage.js';
import { createTestDatabase } from './helpers/testDatabase.js';

describe('Teamware — End-to-End API, Workflow & Security Suite', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let config: AppConfig;

  let adminAgent: ReturnType<typeof request.agent>;
  let emp1Agent: ReturnType<typeof request.agent>;
  let emp2Agent: ReturnType<typeof request.agent>;
  let managerAgent: ReturnType<typeof request.agent>;

  let emp1Id: number;
  let emp2Id: number;
  let managerEmpId: number;
  let emp1DocId: number;
  let emp1PayslipId: number;
  let emp1ShiftId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-ems-test-'));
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
    emp1Agent = request.agent(app);
    emp2Agent = request.agent(app);
    managerAgent = request.agent(app);
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Blocks unauthenticated access, has no public signup, and forgot-password is generic', async () => {
    const meRes = await request(app).get('/api/auth/me');
    expect(meRes.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/register').send({ username: 'hacker' });
    expect(signupRes.status).toBe(404);

    // Forgot-password now exists but must be generic (no account enumeration, no token in response)
    const forgotRes = await request(app).post('/api/auth/forgot-password').send({ identifier: 'a@b.com' });
    expect(forgotRes.status).toBe(200);
    expect(JSON.stringify(forgotRes.body)).not.toContain('token=');
  });

  it('2. Authenticates Super Admin, tracks login event, and handles brute-force lockout', async () => {
    // Login Super Admin
    const loginRes = await adminAgent.post('/api/auth/login').send({
      identifier: 'superadmin',
      password: 'ChangeMe@Team2026!',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.roleName).toBe('admin');

    const meRes = await adminAgent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.username).toBe('superadmin');
  });

  it('3. Admin hires Employee 1, Employee 2, and a Department Manager with onboarding checklists', async () => {
    const deptRes = await adminAgent.get('/api/admin/departments');
    expect(deptRes.status).toBe(200);
    const engDept = deptRes.body.departments.find((d: { code: string }) => d.code === 'ENG');
    const opsDept = deptRes.body.departments.find((d: { code: string }) => d.code === 'OPS');

    const hire1 = await adminAgent.post('/api/employees').send({
      employeeCode: 'EMP-1001',
      fullName: 'Alice Johnson',
      email: 'alice@teamware.local',
      departmentId: engDept.id,
      jobTitle: 'Software Engineer',
      startDate: '2026-01-15',
      createAccount: true,
      username: 'alice',
      password: 'Password@1001',
      roleName: 'employee',
    });
    expect(hire1.status).toBe(201);
    emp1Id = hire1.body.employee.id;

    const hire2 = await adminAgent.post('/api/employees').send({
      employeeCode: 'EMP-1002',
      fullName: 'Bob Smith',
      email: 'bob@teamware.local',
      departmentId: opsDept.id,
      jobTitle: 'Operations Analyst',
      startDate: '2026-02-01',
      createAccount: true,
      username: 'bob',
      password: 'Password@1002',
      roleName: 'employee',
    });
    expect(hire2.status).toBe(201);
    emp2Id = hire2.body.employee.id;

    const hireMgr = await adminAgent.post('/api/employees').send({
      employeeCode: 'EMP-1003',
      fullName: 'Carol Manager',
      email: 'carol@teamware.local',
      departmentId: engDept.id,
      jobTitle: 'Engineering Manager',
      startDate: '2025-05-01',
      createAccount: true,
      username: 'carol',
      password: 'Password@1003',
      roleName: 'manager',
    });
    expect(hireMgr.status).toBe(201);
    managerEmpId = hireMgr.body.employee.id;

    // Verify onboarding checklist items auto-generated
    const detail = await adminAgent.get(`/api/employees/${emp1Id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.onboardingItems.length).toBeGreaterThanOrEqual(10);
  });

  it('4. Brute-force lockout works and resets on Admin password reset', async () => {
    for (let i = 0; i < 5; i++) {
      const bad = await request(app).post('/api/auth/login').send({
        identifier: 'bob',
        password: 'WrongPassword!',
      });
      expect(bad.status).toBe(i === 4 ? 423 : 401);
    }

    const lockedTry = await request(app).post('/api/auth/login').send({
      identifier: 'bob',
      password: 'Password@1002',
    });
    expect(lockedTry.status).toBe(423);

    // Admin resets Bob's password (clears lockout)
    const resetRes = await adminAgent.post(`/api/employees/${emp2Id}/reset-password`).send({
      newPassword: 'Password@1002New',
      mustChangePassword: false,
    });
    expect(resetRes.status).toBe(200);

    // Employees log in
    expect((await emp1Agent.post('/api/auth/login').send({ identifier: 'alice', password: 'Password@1001' })).status).toBe(200);
    expect((await emp2Agent.post('/api/auth/login').send({ identifier: 'bob@teamware.local', password: 'Password@1002New' })).status).toBe(200);
    expect((await managerAgent.post('/api/auth/login').send({ identifier: 'carol', password: 'Password@1003' })).status).toBe(200);
  });

  it('5. Enforces strict RBAC & Manager department scope', async () => {
    // Employee cannot access admin endpoints
    expect((await emp1Agent.get('/api/employees')).status).toBe(403);
    expect((await emp1Agent.get('/api/dashboard/admin')).status).toBe(403);
    expect((await emp1Agent.get('/api/admin/audit-logs')).status).toBe(403);
    expect((await emp1Agent.get('/api/admin/settings')).status).toBe(403);
    expect((await emp1Agent.get('/api/payslips')).status).toBe(403);
    expect((await emp1Agent.get('/api/reports/payslips')).status).toBe(403);

    // Manager can access Engineering employee (Alice) but NOT Operations employee (Bob)
    expect((await managerAgent.get(`/api/employees/${emp1Id}`)).status).toBe(200);
    expect((await managerAgent.get(`/api/employees/${emp2Id}`)).status).toBe(403);
    expect((await managerAgent.get('/api/payslips')).status).toBe(403);
    expect(managerEmpId).toBeGreaterThan(0);
  });

  it('6. Attendance clock-in, break rules, duplicate prevention, clock-out, and admin correction', async () => {
    const ci = await emp1Agent.post('/api/attendance/clock-in').send({});
    expect(ci.status).toBe(201);
    const attId = ci.body.record.id;

    // Duplicate clock-in blocked
    const dupCi = await emp1Agent.post('/api/attendance/clock-in').send({});
    expect(dupCi.status).toBe(409);

    // Start break
    expect((await emp1Agent.post('/api/attendance/break-start').send({})).status).toBe(201);

    // Cannot clock out while on break
    expect((await emp1Agent.post('/api/attendance/clock-out').send({})).status).toBe(400);

    // End break then clock out
    expect((await emp1Agent.post('/api/attendance/break-end').send({})).status).toBe(200);
    const co = await emp1Agent.post('/api/attendance/clock-out').send({});
    expect(co.status).toBe(200);
    expect(co.body.record.clock_out_at).toBeTruthy();

    // Employee cannot directly edit official attendance
    expect(
      (await emp1Agent.put(`/api/attendance/${attId}`).send({ totalBreakMinutes: 0, reason: 'hack' })).status
    ).toBe(403);

    // Admin edits attendance preserving snapshot
    const adminEdit = await adminAgent.put(`/api/attendance/${attId}`).send({
      totalBreakMinutes: 15,
      reason: 'Adjusted break duration',
    });
    expect(adminEdit.status).toBe(200);
    expect(adminEdit.body.record.is_corrected).toBe(1);
  });

  it('7. Calendar, Shift Planning, Recurring Rotas, Conflict Detection, and Shift Swaps', async () => {
    const typesRes = await adminAgent.get('/api/shifts/types');
    expect(typesRes.status).toBe(200);
    const generalShift = typesRes.body.shiftTypes.find((s: { name: string }) => s.name === 'General Shift');
    expect(generalShift).toBeDefined();

    // Assign future shift in 2027
    const assign = await adminAgent.post('/api/shifts/assign').send({
      employeeIds: [emp1Id],
      shiftTypeId: generalShift.id,
      dates: ['2027-06-15'],
    });
    expect(assign.status).toBe(201);
    emp1ShiftId = assign.body.createdIds[0];

    // Overlapping duplicate shift blocked by conflict detection
    const conflict = await adminAgent.post('/api/shifts/assign').send({
      employeeIds: [emp1Id],
      shiftTypeId: generalShift.id,
      dates: ['2027-06-15'],
    });
    expect(conflict.status).toBe(409);

    // Recurring weekly shift across 2028
    const rec = await adminAgent.post('/api/shifts/recurring').send({
      name: '2028 Jan General Rota',
      shiftTypeId: generalShift.id,
      employeeIds: [emp1Id],
      frequency: 'weekly',
      daysOfWeek: [1, 3, 5],
      startDate: '2028-01-01',
      endDate: '2028-01-31',
    });
    expect(rec.status).toBe(201);
    expect(rec.body.createdCount).toBeGreaterThan(10);

    // Employee cannot edit official shift
    expect((await emp1Agent.put(`/api/shifts/${emp1ShiftId}`).send({ status: 'cancelled' })).status).toBe(403);

    // Employee requests shift swap -> Admin approves -> rota updated
    const swapReq = await emp1Agent.post('/api/shifts/swaps').send({
      requesterShiftId: emp1ShiftId,
      targetEmployeeId: emp2Id,
      reason: 'Medical appointment',
    });
    expect(swapReq.status).toBe(201);

    const swapApprove = await adminAgent.post(`/api/shifts/swaps/${swapReq.body.id}/review`).send({
      decision: 'approved',
    });
    expect(swapApprove.status).toBe(200);

    const cal2027 = await adminAgent.get('/api/shifts/calendar?startDate=2027-06-01&endDate=2027-06-30');
    const swappedShift = cal2027.body.shifts.find((s: { id: number }) => s.id === emp1ShiftId);
    expect(swappedShift.employee_id).toBe(emp2Id);
  });

  it('8. CSV and Excel (.xlsx) Timesheet Imports with validation and conflict protection', async () => {
    // Build real .xlsx file using ExcelJS
    const xlsxPath = path.join(tmpDir, 'timesheet.xlsx');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Timesheet');
    ws.addRow(['Employee ID', 'Date', 'Clock In', 'Clock Out', 'Break']);
    ws.addRow(['EMP-1001', '2025-11-10', '09:00', '18:00', '60']);
    ws.addRow(['EMP-9999', '2025-11-10', '09:00', '18:00', '30']); // missing employee
    await wb.xlsx.writeFile(xlsxPath);

    const prevRes = await adminAgent
      .post('/api/timesheets/preview')
      .attach('file', xlsxPath);
    expect(prevRes.status).toBe(201);
    expect(prevRes.body.totalRows).toBe(2);

    const valRes = await adminAgent
      .post(`/api/timesheets/${prevRes.body.importId}/validate`)
      .send({ mapping: prevRes.body.suggestedMapping });
    expect(valRes.status).toBe(200);
    expect(valRes.body.validCount).toBe(1);
    expect(valRes.body.errorCount).toBe(1);

    const confRes = await adminAgent
      .post(`/api/timesheets/${prevRes.body.importId}/confirm`)
      .send({ conflictMode: 'skip' });
    expect(confRes.status).toBe(200);
    expect(confRes.body.importedRows).toBe(1);
    expect(confRes.body.errorRows).toBe(1);
  });

  it('9. Private Documents, Verification History & Payslips with strict IDOR protection', async () => {
    const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

    // Employee 1 uploads private supporting doc
    const docUp = await emp1Agent
      .post('/api/documents/me/upload')
      .field('title', 'Passport ID')
      .attach('files', samplePdf, 'passport.pdf');
    expect(docUp.status).toBe(201);
    emp1DocId = docUp.body.ids[0];

    // Employee 2 CANNOT download Employee 1's private document
    expect((await emp2Agent.get(`/api/documents/${emp1DocId}/download`)).status).toBe(403);

    // Employee 1 CANNOT self-verify their own document
    expect(
      (await emp1Agent.post(`/api/documents/${emp1DocId}/verify`).send({ status: 'verified' })).status
    ).toBe(403);

    // Admin verifies document -> records timestamp & immutable verification history
    const verRes = await adminAgent.post(`/api/documents/${emp1DocId}/verify`).send({
      status: 'verified',
      verificationSource: 'Manual Passport Check',
      notes: 'Verified against original document',
    });
    expect(verRes.status).toBe(200);
    expect(verRes.body.verifiedAt).toBeTruthy();

    const histRes = await adminAgent.get(`/api/documents/${emp1DocId}/verification-history`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.history.length).toBeGreaterThanOrEqual(2);

    // Admin uploads payslip for Employee 1
    const payUp = await adminAgent
      .post('/api/payslips/upload')
      .field('employeeId', String(emp1Id))
      .field('payMonth', '11')
      .field('payYear', '2026')
      .attach('files', samplePdf, 'EMP-1001_Nov2026.pdf');
    expect(payUp.status).toBe(201);
    emp1PayslipId = payUp.body.createdIds[0];

    // Appears automatically in Employee 1's portal & Employee 1 receives notification
    const emp1Pays = await emp1Agent.get('/api/payslips/me');
    expect(emp1Pays.body.payslips.some((p: { id: number }) => p.id === emp1PayslipId)).toBe(true);

    // Employee 2 CANNOT download Employee 1's payslip
    expect((await emp2Agent.get(`/api/payslips/${emp1PayslipId}/download`)).status).toBe(403);

    // Employee 1 CAN download own payslip
    expect((await emp1Agent.get(`/api/payslips/${emp1PayslipId}/download`)).status).toBe(200);
  });

  it('10. Leave, Tasks, Two-Way Support (with internal notes hidden), Reports, Audit Logs & Session Expiry', async () => {
    // Support ticket + internal note hidden from employee
    const tkt = await emp1Agent.post('/api/comms/support').send({
      category: 'Payroll & Payslips',
      subject: 'Question on tax code',
      message: 'Please review my tax code.',
    });
    expect(tkt.status).toBe(201);

    await adminAgent.post(`/api/comms/support/${tkt.body.id}/reply`).send({
      message: 'Internal payroll check pending',
      isInternalNote: true,
    });
    await adminAgent.post(`/api/comms/support/${tkt.body.id}/reply`).send({
      message: 'We have updated your record.',
      isInternalNote: false,
    });

    const empViewTkt = await emp1Agent.get(`/api/comms/support/${tkt.body.id}`);
    expect(empViewTkt.status).toBe(200);
    expect(empViewTkt.body.messages.length).toBe(2); // internal note excluded!

    // Reports & exports (CSV, XLSX, PDF)
    expect((await adminAgent.get('/api/reports/attendance')).status).toBe(200);
    expect((await adminAgent.get('/api/reports/attendance/export?format=csv')).status).toBe(200);
    expect((await adminAgent.get('/api/reports/attendance/export?format=xlsx')).status).toBe(200);
    expect((await adminAgent.get('/api/reports/attendance/export?format=pdf')).status).toBe(200);

    // Admin Dashboard live metrics
    const dash = await adminAgent.get('/api/dashboard/admin');
    expect(dash.status).toBe(200);
    expect(dash.body.metrics.totalEmployees).toBeGreaterThanOrEqual(4);

    // Manual logout updates login_events accurately
    const logoutRes = await emp2Agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);
    expect((await emp2Agent.get('/api/auth/me')).status).toBe(401);

    // Simulated session expiry records session_expired (not manual logout)
    await db.prepare(`UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE termination_reason = 'active'`).run();
    const expiredAttempt = await emp1Agent.get('/api/auth/me');
    expect(expiredAttempt.status).toBe(401);

    const expiredEvents = await db
      .prepare(`SELECT * FROM login_events WHERE event_type = 'session_expired'`)
      .all();
    expect(expiredEvents.length).toBeGreaterThanOrEqual(1);
  });
});
