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
import { buildExpiries } from '../src/routes/dashboardRoutes.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe('Phase 4 — Help/tour state & expiry visibility', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let owner: ReturnType<typeof request.agent>;
  let other: ReturnType<typeof request.agent>;
  let employeeId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-phase4-'));
    const testDb = await createTestDatabase();
    db = testDb.db;
    cleanupDb = testDb.cleanup;
    const config: AppConfig = {
      port: 0,
      nodeEnv: 'test',
      appOrigin: 'http://localhost:5173',
      appPublicUrl: 'http://localhost:5173',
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
      stripeSecretKey: '',
      stripeWebhookSecret: '',
      stripePrices: {
        starter_monthly: '', starter_annual: '',
        growth_monthly: '', growth_annual: '',
        business_monthly: '', business_annual: '',
      },
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);

    owner = request.agent(app);
    const signup = await owner.post('/api/auth/signup').send({
      companyName: 'Expiry Care Ltd',
      fullName: 'Olivia Owner',
      email: 'olivia@expiry.example.co.uk',
      password: 'OwnerPass2026',
    });
    expect(signup.status).toBe(201);

    other = request.agent(app);
    const signupB = await other.post('/api/auth/signup').send({
      companyName: 'Other Co Ltd',
      fullName: 'Oscar Other',
      email: 'oscar@other.example.co.uk',
      password: 'OtherPass2026',
    });
    expect(signupB.status).toBe(201);

    const hire = await owner.post('/api/employees').send({
      employeeCode: 'EXP-001', fullName: 'Vera Visa', email: 'vera@expiry.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-05',
    });
    expect(hire.status, JSON.stringify(hire.body)).toBe(201);
    employeeId = hire.body.employee.id;

    await db.prepare(
      `UPDATE employees SET visa_type = 'Skilled Worker', visa_expiry_date = ?,
         passport_expiry_date = ?, probation_end_date = ? WHERE id = ?`
    ).run(day(10), day(-5), day(45), employeeId);

    // Another company's employee with an imminent visa expiry must never leak.
    const hireB = await other.post('/api/employees').send({
      employeeCode: 'OTH-001', fullName: 'Hidden Harry', email: 'harry@other.example.co.uk',
      createAccount: false, jobTitle: 'Driver', startDate: '2026-01-05',
    });
    expect(hireB.status).toBe(201);
    await db.prepare(`UPDATE employees SET visa_expiry_date = ? WHERE id = ?`).run(day(3), hireB.body.employee.id);
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('buildExpiries sorts soonest first, colour-codes urgency, drops past probation', () => {
    const items = buildExpiries(
      [{
        id: 1, full_name: 'Test Person', employee_code: 'T1', visa_type: 'Skilled Worker',
        visa_expiry_date: day(10), passport_expiry_date: day(-2), probation_end_date: day(-1),
      }],
      day(0),
      90
    );
    expect(items.map((x) => x.kind)).toEqual(['passport', 'visa']);
    expect(items[0].urgency).toBe('overdue');
    expect(items[1].urgency).toBe('due30');
    expect(items[1].label).toContain('Skilled Worker');
  });

  it('tour state: null on first login, persisted on complete, per user', async () => {
    const meBefore = await owner.get('/api/auth/me');
    expect(meBefore.status).toBe(200);
    expect(meBefore.body.user.tourCompletedAt).toBeNull();

    const done = await owner.post('/api/auth/tour-complete').send({});
    expect(done.status).toBe(200);
    expect(done.body.tourCompletedAt).toBeTruthy();

    const meAfter = await owner.get('/api/auth/me');
    expect(meAfter.body.user.tourCompletedAt).toBe(done.body.tourCompletedAt);

    // A different user still has not seen the tour.
    const meOther = await other.get('/api/auth/me');
    expect(meOther.body.user.tourCompletedAt).toBeNull();

    // Signed-out requests are rejected.
    expect((await request(app).post('/api/auth/tour-complete').send({})).status).toBe(401);
  });

  it('admin dashboard lists expiries colour-coded, soonest first, tenant-scoped', async () => {
    const res = await owner.get('/api/dashboard/admin');
    expect(res.status).toBe(200);
    const expiries = res.body.lists.expiries;
    expect(Array.isArray(expiries)).toBe(true);

    const vera = expiries.filter((x: any) => x.employeeId === employeeId);
    expect(vera.map((x: any) => x.kind)).toEqual(['passport', 'visa', 'probation']);
    expect(vera[0].urgency).toBe('overdue');
    expect(vera[0].daysLeft).toBe(-5);
    expect(vera[1].urgency).toBe('due30');
    expect(vera[2].urgency).toBe('due90');
    expect(res.body.metrics.expiriesOverdue).toBeGreaterThanOrEqual(1);

    // No cross-tenant leak.
    expect(expiries.some((x: any) => x.employeeName === 'Hidden Harry')).toBe(false);
  });

  it('employee dashboard shows own expiry dates', async () => {
    // Give the owner (who has an employee record) a visa date and check My space data.
    const me = await owner.get('/api/auth/me');
    const ownId = me.body.user.employeeId;
    expect(ownId).toBeTruthy();
    await db.prepare(`UPDATE employees SET visa_type = 'Health and Care', visa_expiry_date = ? WHERE id = ?`)
      .run(day(200), ownId);

    const res = await owner.get('/api/dashboard/employee');
    expect(res.status).toBe(200);
    const mine = res.body.myExpiries;
    expect(mine).toHaveLength(1);
    expect(mine[0].kind).toBe('visa');
    expect(mine[0].daysLeft).toBe(200);
    expect(mine[0].urgency).toBe('later');
  });
});
