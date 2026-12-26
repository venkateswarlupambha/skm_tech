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
import {
  dailyRunDecision, nextScheduledRun, runDailyRemindersTick, scheduleFromConfig,
} from '../src/services/reminderScheduler.js';

describe('Phase 10 — Automatic daily reminders', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let config: AppConfig;
  let aAgent: ReturnType<typeof request.agent>;
  let bAgent: ReturnType<typeof request.agent>;
  let aCompanyId: number;
  let bCompanyId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-phase10-'));
    const testDb = await createTestDatabase();
    db = testDb.db;
    cleanupDb = testDb.cleanup;
    config = {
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
      remindersEnabled: true,
      reminderTime: '07:00',
      reminderTimezone: 'Europe/London',
      reminderHourUtc: null,
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);

    aAgent = request.agent(app);
    const resA = await aAgent.post('/api/auth/signup').send({
      companyName: 'Reminder Alpha Ltd', fullName: 'Alice Alpha',
      email: 'alice@reminder-alpha.example.co.uk', password: 'AlphaPass@2026!',
    });
    expect(resA.status).toBe(201);
    aCompanyId = resA.body.company.id;

    bAgent = request.agent(app);
    const resB = await bAgent.post('/api/auth/signup').send({
      companyName: 'Reminder Beta Ltd', fullName: 'Brian Beta',
      email: 'brian@reminder-beta.example.co.uk', password: 'BetaPass@2026!',
    });
    expect(resB.status).toBe(201);
    bCompanyId = resB.body.company.id;

    // Both owners' visas expire 2026-06-25 (10 days after the first tick).
    await db.prepare(
      `UPDATE employees SET visa_type = 'Skilled Worker', visa_expiry_date = '2026-06-25'
       WHERE company_id IN (?, ?)`
    ).run(aCompanyId, bCompanyId);
    // Company B turns daily reminders off.
    const off = await bAgent.put('/api/admin/settings').send({ daily_reminders_enabled: false });
    expect(off.status).toBe(200);
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('schedule maths: Europe/London 07:00 across BST/GMT, UTC override, due/not-due', () => {
    const schedule = scheduleFromConfig(config);
    expect(schedule).toEqual({ hour: 7, minute: 0, timeZone: 'Europe/London' });
    // Summer (BST): 07:00 London = 06:00 UTC. Winter (GMT): 07:00 UTC.
    expect(nextScheduledRun(new Date('2026-06-15T05:00:00Z'), schedule).toISOString())
      .toBe('2026-06-15T06:00:00.000Z');
    expect(nextScheduledRun(new Date('2026-01-15T05:00:00Z'), schedule).toISOString())
      .toBe('2026-01-15T07:00:00.000Z');
    expect(nextScheduledRun(new Date('2026-06-15T08:00:00Z'), schedule).toISOString())
      .toBe('2026-06-16T06:00:00.000Z');

    const utc = scheduleFromConfig({ ...config, reminderHourUtc: 9 });
    expect(utc).toEqual({ hour: 9, minute: 0, timeZone: 'UTC' });

    // Before today's time, last run yesterday morning (<24h): not due.
    expect(dailyRunDecision(
      new Date('2026-06-15T04:00:00Z'), new Date('2026-06-14T06:05:00Z'), schedule
    )).toBeNull();
    // After today's time, no run today: scheduled.
    expect(dailyRunDecision(
      new Date('2026-06-15T08:00:00Z'), new Date('2026-06-14T06:05:00Z'), schedule
    )).toBe('scheduled');
    // Already ran today: never again.
    expect(dailyRunDecision(
      new Date('2026-06-15T09:00:00Z'), new Date('2026-06-15T06:05:00Z'), schedule
    )).toBeNull();
    // Before today's time but last run >24h ago (server was down): catch-up.
    expect(dailyRunDecision(
      new Date('2026-06-15T04:00:00Z'), new Date('2026-06-13T06:05:00Z'), schedule
    )).toBe('catchup');
    expect(dailyRunDecision(new Date('2026-06-15T04:00:00Z'), null, schedule)).toBe('catchup');
  });

  it('tick sends due reminders once; second tick same day sends nothing; disabled company skipped', async () => {
    const now = new Date('2026-06-15T08:00:00Z'); // 09:00 BST, after 07:00
    const first = await runDailyRemindersTick(db, config, now);
    const a = first.companies.find((c) => c.companyId === aCompanyId);
    const b = first.companies.find((c) => c.companyId === bCompanyId);
    expect(a?.outcome).toBe('sent');
    expect(a?.trigger).toBe('scheduled');
    expect(a?.sent).toBeGreaterThanOrEqual(1);
    expect(b?.outcome).toBe('disabled');

    const logA = await db.prepare(
      `SELECT COUNT(*) AS n FROM reminder_log WHERE company_id = ? AND reminder_type = 'visa_expiry'`
    ).get(aCompanyId) as { n: number };
    expect(Number(logA.n)).toBe(1);
    // Tenant isolation: nothing at all sent for the disabled company.
    const logB = await db.prepare(
      `SELECT COUNT(*) AS n FROM reminder_log WHERE company_id = ?`
    ).get(bCompanyId) as { n: number };
    expect(Number(logB.n)).toBe(0);
    const notifB = await db.prepare(
      `SELECT COUNT(*) AS n FROM notifications WHERE company_id = ? AND category = 'reminder'`
    ).get(bCompanyId) as { n: number };
    expect(Number(notifB.n)).toBe(0);
    const notifA = await db.prepare(
      `SELECT COUNT(*) AS n FROM notifications WHERE company_id = ? AND category = 'reminder'`
    ).get(aCompanyId) as { n: number };
    expect(Number(notifA.n)).toBeGreaterThanOrEqual(1);

    // Same day again: not due, no new log rows or notifications.
    const second = await runDailyRemindersTick(db, config, new Date('2026-06-15T10:00:00Z'));
    expect(second.companies.find((c) => c.companyId === aCompanyId)?.outcome).toBe('not-due');
    const logA2 = await db.prepare(
      `SELECT COUNT(*) AS n FROM reminder_log WHERE company_id = ?`
    ).get(aCompanyId) as { n: number };
    expect(Number(logA2.n)).toBe(1);

    // Status endpoint: last/next run for A; B shows disabled.
    const statusA = await aAgent.get('/api/admin/reminders');
    expect(statusA.status).toBe(200);
    expect(statusA.body.status.companyEnabled).toBe(true);
    expect(statusA.body.status.schedule).toBe('07:00 Europe/London');
    expect(statusA.body.status.lastRun.triggerSource).toBe('scheduled');
    expect(statusA.body.status.nextRunAt).toBeTruthy();
    const statusB = await bAgent.get('/api/admin/reminders');
    expect(statusB.body.status.companyEnabled).toBe(false);
    expect(statusB.body.status.nextRunAt).toBeNull();
    expect(statusB.body.status.lastRun).toBeNull();
  });

  it('interview reminders join the daily run and dedupe', async () => {
    const cand = await db.prepare(
      `INSERT INTO candidates (company_id, full_name, email, stage, stage_changed_at, created_at, updated_at)
       VALUES (?, 'Priya Candidate', 'priya@example.co.uk', 'interview', ?, ?, ?) RETURNING id`
    ).get(aCompanyId, '2026-06-15T08:00:00Z', '2026-06-15T08:00:00Z', '2026-06-15T08:00:00Z') as { id: number };
    await db.prepare(
      `INSERT INTO candidate_interviews (company_id, candidate_id, title, interview_type, scheduled_at, interviewers, status, created_at, updated_at)
       VALUES (?, ?, 'Interview', 'video', '2026-06-17T10:00:00.000Z', 'Alice Alpha', 'scheduled', ?, ?)`
    ).run(aCompanyId, cand.id, '2026-06-15T08:00:00Z', '2026-06-15T08:00:00Z');

    const tick = await runDailyRemindersTick(db, config, new Date('2026-06-16T08:00:00Z'));
    const a = tick.companies.find((c) => c.companyId === aCompanyId);
    expect(a?.outcome).toBe('sent');
    expect(a?.sent).toBeGreaterThanOrEqual(1);
    const log = await db.prepare(
      `SELECT COUNT(*) AS n FROM reminder_log WHERE company_id = ? AND reminder_type = 'interview' AND candidate_id = ?`
    ).get(aCompanyId, cand.id) as { n: number };
    expect(Number(log.n)).toBe(1);

    const again = await runDailyRemindersTick(db, config, new Date('2026-06-16T12:00:00Z'));
    expect(again.companies.find((c) => c.companyId === aCompanyId)?.outcome).toBe('not-due');
  });

  it('catch-up: before scheduled time but last run >24h ago runs immediately', async () => {
    // 2026-06-17 04:00Z = 05:00 BST (before 07:00); last run finished
    // 2026-06-16 08:00Z, only 20h ago: not due yet.
    const early = await runDailyRemindersTick(db, config, new Date('2026-06-17T04:00:00Z'));
    expect(early.companies.find((c) => c.companyId === aCompanyId)?.outcome).toBe('not-due');

    // Pretend the server was down: last completed daily run was 2 days ago.
    await db.prepare(
      `UPDATE reminder_runs SET finished_at = '2026-06-15T08:00:00.000Z'
       WHERE company_id = ? AND kind = 'daily' AND status = 'completed'`
    ).run(aCompanyId);
    const catchup = await runDailyRemindersTick(db, config, new Date('2026-06-17T04:00:00Z'));
    const a = catchup.companies.find((c) => c.companyId === aCompanyId);
    expect(a?.outcome).toBe('sent');
    expect(a?.trigger).toBe('catchup');
    const row = await db.prepare(
      `SELECT trigger_source, status FROM reminder_runs
       WHERE company_id = ? AND kind = 'daily' AND run_date = '2026-06-17'`
    ).get(aCompanyId) as { trigger_source: string; status: string };
    expect(row).toEqual({ trigger_source: 'catchup', status: 'completed' });
  });

  it('settings validation + manual run is recorded for the status card', async () => {
    const bad = await aAgent.put('/api/admin/settings').send({ reminder_lead_days: 45 });
    expect(bad.status).toBe(400);
    const good = await aAgent.put('/api/admin/settings').send({ reminder_lead_days: 30 });
    expect(good.status).toBe(200);
    expect(good.body.settings.reminder_lead_days).toBe(30);

    // Manual run uses the real today: clear the June fixtures first so
    // nothing is due, proving the manual path dedupes/records cleanly.
    await db.prepare(`UPDATE employees SET visa_expiry_date = NULL WHERE company_id = ?`).run(aCompanyId);
    const run = await aAgent.post('/api/admin/reminders/run').send({});
    expect(run.status).toBe(200);
    expect(run.body.sent).toBe(0);
    const status = await aAgent.get('/api/admin/reminders');
    expect(status.body.status.leadDays).toBe(30);
    expect(status.body.status.lastRun.kind).toBe('manual');
  });

  it('scheduler disabled by env: tick skips everything', async () => {
    const res = await runDailyRemindersTick(db, { ...config, remindersEnabled: false }, new Date('2026-06-18T08:00:00Z'));
    expect(res.skipped).toBe('disabled');
    expect(res.companies).toEqual([]);
  });
});
