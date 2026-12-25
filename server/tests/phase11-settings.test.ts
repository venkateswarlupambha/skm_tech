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
import { normaliseFeatureToggles, FEATURE_KEYS } from '../src/services/featureService.js';

describe('Phase 11 — Settings Centre feature toggles + theme preferences', () => {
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skm-phase11-'));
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
      seedAdminEmail: 'superadmin@skmtech.local',
      seedAdminPassword: 'ChangeMe@SKM2026!',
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
      companyName: 'Settings Alpha Ltd', fullName: 'Alice Alpha',
      email: 'alice@settings-alpha.example.co.uk', password: 'AlphaPass@2026!',
    });
    expect(resA.status).toBe(201);
    aCompanyId = resA.body.company.id;

    bAgent = request.agent(app);
    const resB = await bAgent.post('/api/auth/signup').send({
      companyName: 'Settings Beta Ltd', fullName: 'Brian Beta',
      email: 'brian@settings-beta.example.co.uk', password: 'BetaPass@2026!',
    });
    expect(resB.status).toBe(201);
    bCompanyId = resB.body.company.id;
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('normalise: missing/unknown default ON, only explicit false is off', () => {
    const all = normaliseFeatureToggles(undefined);
    for (const k of FEATURE_KEYS) expect(all[k]).toBe(true);
    const some = normaliseFeatureToggles({ hiring: false, bogus: false, tasks: 'no' });
    expect(some.hiring).toBe(false);
    expect(some.tasks).toBe(true);
    expect(Object.keys(some)).toHaveLength(FEATURE_KEYS.length);
  });

  it('defaults: all features on in public-settings; module APIs reachable', async () => {
    const pub = await aAgent.get('/api/admin/public-settings');
    expect(pub.status).toBe(200);
    for (const k of FEATURE_KEYS) expect(pub.body.features[k]).toBe(true);
    expect((await aAgent.get('/api/hiring/overview')).status).not.toBe(403);
    expect((await aAgent.get('/api/tasks')).status).not.toBe(403);
  });

  it('toggle off persists, gates API with 403 feature_disabled, other company unaffected', async () => {
    const off = await aAgent.put('/api/admin/settings').send({ feature_toggles: { hiring: false, tasks: false } });
    expect(off.status).toBe(200);
    expect(off.body.settings.feature_toggles.hiring).toBe(false);
    expect(off.body.settings.feature_toggles.leave).toBe(true);

    const pub = await aAgent.get('/api/admin/public-settings');
    expect(pub.body.features.hiring).toBe(false);
    expect(pub.body.features.tasks).toBe(false);

    const gated = await aAgent.get('/api/hiring/overview');
    expect(gated.status).toBe(403);
    expect(gated.body.code).toBe('feature_disabled');
    expect(gated.body.feature).toBe('hiring');
    expect((await aAgent.get('/api/tasks')).status).toBe(403);
    // Core + still-on modules keep working.
    expect((await aAgent.get('/api/dashboard/admin')).status).toBe(200);
    expect((await aAgent.get('/api/leave/types')).status).not.toBe(403);

    // Tenant isolation: company B still has hiring/tasks on.
    const pubB = await bAgent.get('/api/admin/public-settings');
    expect(pubB.body.features.hiring).toBe(true);
    expect((await bAgent.get('/api/hiring/overview')).status).not.toBe(403);
  });

  it('support + announcements sub-paths gate; platform console path does not', async () => {
    await aAgent.put('/api/admin/settings').send({ feature_toggles: { support: false, announcements: false } });
    expect((await aAgent.get('/api/comms/support')).status).toBe(403);
    expect((await aAgent.get('/api/comms/announcements')).status).toBe(403);
    expect((await aAgent.get('/api/support/tickets')).status).toBe(403);
    expect((await aAgent.get('/api/comms/notifications')).status).toBe(200);
    expect((await aAgent.get('/api/platform/me')).status).toBe(200);
  });

  it('invalid toggles rejected; turning back on restores access, data preserved', async () => {
    expect((await aAgent.put('/api/admin/settings').send({ feature_toggles: { nope: false } })).status).toBe(400);
    expect((await aAgent.put('/api/admin/settings').send({ feature_toggles: { hiring: 'off' } })).status).toBe(400);
    expect((await aAgent.put('/api/admin/settings').send({ feature_toggles: [1] })).status).toBe(400);

    const on = await aAgent.put('/api/admin/settings').send({ feature_toggles: {} });
    expect(on.status).toBe(200);
    expect((await aAgent.get('/api/hiring/overview')).status).not.toBe(403);
    expect((await aAgent.get('/api/comms/support')).status).not.toBe(403);
  });

  it('unauthenticated requests still get 401, not feature 403', async () => {
    await aAgent.put('/api/admin/settings').send({ feature_toggles: { hiring: false } });
    const anon = await request(app).get('/api/hiring/overview');
    expect(anon.status).toBe(401);
    await aAgent.put('/api/admin/settings').send({ feature_toggles: {} });
  });

  it('theme + notification preferences persist per user', async () => {
    const me0 = await aAgent.get('/api/auth/me');
    expect(me0.body.user.themePreference).toBe('system');
    expect(me0.body.user.notifyEmail).toBe(true);
    expect(me0.body.user.notifyInApp).toBe(true);

    const saved = await aAgent.patch('/api/auth/preferences').send({ themePreference: 'dark', notifyEmail: false });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ themePreference: 'dark', notifyEmail: false, notifyInApp: true });

    const me1 = await aAgent.get('/api/auth/me');
    expect(me1.body.user.themePreference).toBe('dark');
    expect(me1.body.user.notifyEmail).toBe(false);

    // Other user unaffected; invalid theme rejected.
    const meB = await bAgent.get('/api/auth/me');
    expect(meB.body.user.themePreference).toBe('system');
    expect((await aAgent.patch('/api/auth/preferences').send({ themePreference: 'blue' })).status).toBe(400);
  });
});
