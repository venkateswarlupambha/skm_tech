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

describe('Phase 1 — Invite links, offer letters, approvals, historical documents, UK defaults', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let adminAgent: ReturnType<typeof request.agent>;
  let empId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-phase1-'));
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
      // No SMTP in tests: invite flow must return a prepared email.
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);
    adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ identifier: 'superadmin', password: 'ChangeMe@Team2026!' });

    const hire = await adminAgent.post('/api/employees').send({
      employeeCode: 'EMP-3001',
      fullName: 'Priya Patel',
      email: 'priya@example.co.uk',
      jobTitle: 'Care Coordinator',
      startDate: '2026-02-02',
      createAccount: true,
      username: 'priya',
      password: 'Initial@123',
      roleName: 'employee',
    });
    expect(hire.status).toBe(201);
    empId = hire.body.employee.id;
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds UK bank holidays and GBP branding defaults', async () => {
    const pub = await request(app).get('/api/admin/public-settings');
    expect(pub.status).toBe(200);
    expect(pub.body.currency).toBe('GBP');
    expect(pub.body.country).toBe('United Kingdom');
    expect(pub.body.brandColor).toMatch(/^#[0-9a-f]{6}$/i);
    const holidays = await db.prepare(
      `SELECT name, holiday_date FROM holidays WHERE holiday_type = 'public' ORDER BY holiday_date`
    ).all() as Array<{ name: string; holiday_date: string }>;
    expect(holidays.length).toBeGreaterThanOrEqual(16);
    expect(holidays.some((h) => h.name === 'Christmas Day')).toBe(true);
  });

  it('invite link: prepared email fallback, single-use set-password, resend revokes old link', async () => {
    const first = await adminAgent.post(`/api/employees/${empId}/send-login-details`).send({});
    expect(first.status).toBe(200);
    expect(first.body.sent).toBe(false); // no SMTP in tests
    expect(first.body.prepared.text).toContain('/set-password?token=');
    expect(first.body.prepared.text).not.toContain('Initial@123');
    const firstToken = new URL(first.body.prepared.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;

    // Resend revokes the first link
    const second = await adminAgent.post(`/api/employees/${empId}/send-login-details`).send({});
    const secondToken = new URL(second.body.prepared.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
    expect(secondToken).not.toBe(firstToken);
    expect((await request(app).get(`/api/auth/invite/validate?token=${firstToken}`)).status).toBe(400);

    const valid = await request(app).get(`/api/auth/invite/validate?token=${secondToken}`);
    expect(valid.status).toBe(200);
    expect(valid.body.username).toBe('priya');

    const accept = await request(app).post('/api/auth/invite/accept').send({ token: secondToken, newPassword: 'MyOwnPass@2026' });
    expect(accept.status).toBe(200);
    // Single use
    expect((await request(app).post('/api/auth/invite/accept').send({ token: secondToken, newPassword: 'Another@2026' })).status).toBe(400);
    // New password works, old initial password does not
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ identifier: 'priya', password: 'MyOwnPass@2026' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ identifier: 'priya', password: 'Initial@123' })).status).toBe(401);
  });

  it('forgot-password is generic and never returns a token', async () => {
    const known = await request(app).post('/api/auth/forgot-password').send({ identifier: 'priya@example.co.uk' });
    expect(known.status).toBe(200);
    expect(JSON.stringify(known.body)).not.toContain('token=');
    const unknown = await request(app).post('/api/auth/forgot-password').send({ identifier: 'nobody@example.co.uk' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(known.body.message);
  });

  it('revoke invites blocks outstanding links', async () => {
    const invite = await adminAgent.post(`/api/employees/${empId}/send-login-details`).send({});
    const token = new URL(invite.body.prepared.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
    const revoke = await adminAgent.post(`/api/employees/${empId}/revoke-invites`).send({});
    expect(revoke.status).toBe(200);
    expect(revoke.body.revoked).toBeGreaterThanOrEqual(1);
    expect((await request(app).get(`/api/auth/invite/validate?token=${token}`)).status).toBe(400);
  });

  it('generates an offer-letter PDF and saves it to employee documents', async () => {
    const res = await adminAgent
      .post(`/api/employees/${empId}/offer-letter`)
      .send({ salaryGbp: 32000, salaryPeriod: 'year', hoursPerWeek: 37.5, workLocation: 'London (hybrid)', probationMonths: 3, noticePeriod: '1 month', annualLeaveDays: 25 })
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const docs = await adminAgent.get(`/api/documents?employeeId=${empId}`);
    expect(docs.body.documents.some((d: { title: string }) => d.title.includes('Offer Letter'))).toBe(true);
  });

  it('historical documents keep their document year and are filterable by year', async () => {
    const upload = await adminAgent
      .post('/api/documents/upload')
      .field('scope', 'employee')
      .field('ownerEmployeeId', String(empId))
      .field('folderName', '2023/Contracts')
      .field('documentDate', '2023-05-15')
      .field('title', 'Old contract 2023')
      .attach('files', Buffer.from('historical contract'), 'old-contract.txt');
    expect(upload.status).toBe(201);
    const byYear = await adminAgent.get('/api/documents?year=2023');
    expect(byYear.body.documents.some((d: { title: string }) => d.title === 'Old contract 2023')).toBe(true);
    const wrongYear = await adminAgent.get('/api/documents?year=2024');
    expect(wrongYear.body.documents.some((d: { title: string }) => d.title === 'Old contract 2023')).toBe(false);
  });

  it('approvals centre aggregates pending items', async () => {
    const res = await adminAgent.get('/api/admin/approvals');
    expect(res.status).toBe(200);
    expect(res.body.counts).toHaveProperty('leave');
    expect(res.body.counts).toHaveProperty('expiries');
    expect(typeof res.body.total).toBe('number');
  });
});
