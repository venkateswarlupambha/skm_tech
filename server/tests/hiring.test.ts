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

describe('SKM TECH EMS — Recruitment / Hiring module', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let admin: ReturnType<typeof request.agent>;
  let employee: ReturnType<typeof request.agent>;
  let jobId: number;
  let candidateId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skm-ems-hiring-'));
    const testDb = await createTestDatabase();
    db = testDb.db;
    cleanupDb = testDb.cleanup;
    const config: AppConfig = {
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
      seedAdminEmail: 'superadmin@skmtech.local',
      seedAdminPassword: 'ChangeMe@SKM2026!',
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    const app = createApp(db, config);
    admin = request.agent(app);
    employee = request.agent(app);
    await admin.post('/api/auth/login').send({ identifier: 'superadmin', password: 'ChangeMe@SKM2026!' });
    await admin.post('/api/employees').send({
      fullName: 'Plain Employee', email: 'plain@skmtech.local', startDate: '2026-01-01',
      createAccount: true, username: 'plainemp', password: 'Password@1234', roleName: 'employee',
    });
    await employee.post('/api/auth/login').send({ identifier: 'plainemp', password: 'Password@1234' });
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('blocks non-admin employees from the hiring API', async () => {
    const res = await employee.get('/api/hiring/summary');
    expect(res.status).toBe(403);
  });

  it('creates and lists a job opening', async () => {
    const res = await admin.post('/api/hiring/jobs').send({ title: 'Support Engineer', openingsCount: 1, location: 'London' });
    expect(res.status).toBe(201);
    jobId = res.body.job.id;
    const list = await admin.get('/api/hiring/jobs');
    expect(list.body.jobs.find((j: { id: number }) => j.id === jobId)).toMatchObject({ title: 'Support Engineer', candidate_count: 0 });
  });

  it('adds a candidate, moves stages, and records the timeline', async () => {
    const res = await admin.post('/api/hiring/candidates').send({
      jobOpeningId: jobId, fullName: 'Grace Hopper', email: 'grace@example.com', source: 'referral',
    });
    expect(res.status).toBe(201);
    candidateId = res.body.candidate.id;
    expect(res.body.candidate.stage).toBe('new');

    const moved = await admin.patch(`/api/hiring/candidates/${candidateId}/stage`).send({ stage: 'screening' });
    expect(moved.body.candidate.stage).toBe('screening');

    await admin.post(`/api/hiring/candidates/${candidateId}/notes`).send({ content: 'Strong communicator' });
    const detail = await admin.get(`/api/hiring/candidates/${candidateId}`);
    const types = detail.body.activities.map((a: { activity_type: string }) => a.activity_type);
    expect(types).toEqual(expect.arrayContaining(['created', 'stage_change', 'note']));
  });

  it('scheduling an interview auto-advances the candidate to Interview', async () => {
    const when = new Date(Date.now() + 2 * 86400_000).toISOString();
    const res = await admin.post(`/api/hiring/candidates/${candidateId}/interviews`).send({ scheduledAt: when, mode: 'video' });
    expect(res.status).toBe(201);
    const detail = await admin.get(`/api/hiring/candidates/${candidateId}`);
    expect(detail.body.candidate.stage).toBe('interview');
    expect(detail.body.candidate.next_interview_at).toBe(when);
    const upcoming = await admin.get('/api/hiring/interviews');
    expect(upcoming.body.interviews.some((i: { candidate_id: number }) => i.candidate_id === candidateId)).toBe(true);
  });

  it('rejects a stage outside the pipeline', async () => {
    const res = await admin.patch(`/api/hiring/candidates/${candidateId}/stage`).send({ stage: 'maybe' });
    expect(res.status).toBe(400);
  });

  it('converts a candidate into an employee, fills the job, and blocks double conversion', async () => {
    const res = await admin.post(`/api/hiring/candidates/${candidateId}/convert`).send({
      startDate: '2027-01-04', jobTitle: 'Support Engineer', createAccount: true,
      username: 'grace', password: 'Password@5678', roleName: 'employee',
    });
    expect(res.status).toBe(201);
    const emp = await admin.get(`/api/employees/${res.body.employeeId}`);
    expect(emp.status).toBe(200);

    const detail = await admin.get(`/api/hiring/candidates/${candidateId}`);
    expect(detail.body.candidate.stage).toBe('hired');
    expect(detail.body.candidate.employee_id).toBe(res.body.employeeId);

    const jobs = await admin.get('/api/hiring/jobs');
    expect(jobs.body.jobs.find((j: { id: number }) => j.id === jobId).status).toBe('filled');

    const again = await admin.post(`/api/hiring/candidates/${candidateId}/convert`).send({
      startDate: '2027-01-04', createAccount: false,
    });
    expect(again.status).toBe(409);
  });

  it('reports pipeline metrics', async () => {
    await admin.post('/api/hiring/candidates').send({ fullName: 'Rejected Person', source: 'linkedin', stage: 'rejected' });
    const res = await admin.get('/api/hiring/summary');
    expect(res.status).toBe(200);
    expect(res.body.stageCounts.hired).toBe(1);
    expect(res.body.stageCounts.rejected).toBe(1);
    expect(res.body.hireRate).toBe(50);
    expect(res.body.hiredLast30Days).toBe(1);
    expect(res.body.monthly).toHaveLength(6);
    expect(res.body.sources.find((s: { source: string }) => s.source === 'referral')).toMatchObject({ total: 1, hired: 1 });
  });
});
