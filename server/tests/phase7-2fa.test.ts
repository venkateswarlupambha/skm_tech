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
  base32Encode, hotpCode, totpCode, verifyTotp,
  encryptSecret, decryptSecret, generateTotpSecret,
} from '../src/services/twoFactorService.js';

describe('TOTP primitives (RFC 4226/6238 vectors)', () => {
  // RFC 4226 test secret: ASCII "12345678901234567890"
  const secret = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

  it('matches RFC 4226 HOTP values', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314',
      '254676', '287922', '162583', '399871', '520489'];
    expected.forEach((code, counter) => expect(hotpCode(secret, counter)).toBe(code));
  });

  it('matches RFC 6238 TOTP values (SHA-1, 8 digits)', () => {
    expect(totpCode(secret, 59_000, 8)).toBe('94287082');
    expect(totpCode(secret, 1111111109_000, 8)).toBe('07081804');
    expect(totpCode(secret, 1234567890_000, 8)).toBe('89005924');
  });

  it('verifyTotp accepts ±1 window and rejects outside it', () => {
    const t = 1_700_000_000_000;
    expect(verifyTotp(secret, totpCode(secret, t), t)).not.toBeNull();
    expect(verifyTotp(secret, totpCode(secret, t - 30000), t)).not.toBeNull();
    expect(verifyTotp(secret, totpCode(secret, t + 30000), t)).not.toBeNull();
    expect(verifyTotp(secret, totpCode(secret, t - 120000), t)).toBeNull();
    expect(verifyTotp(secret, '12345', t)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', t)).toBeNull();
  });

  it('secret encryption round-trips and fails closed without the key', () => {
    const s = generateTotpSecret();
    const enc = encryptSecret(s, 'test-app-secret');
    expect(enc.startsWith('enc:v1:')).toBe(true);
    expect(enc).not.toContain(s);
    expect(decryptSecret(enc, 'test-app-secret')).toBe(s);
    expect(decryptSecret(enc, 'wrong-secret')).toBeNull();
    expect(decryptSecret(enc)).toBeNull();
    expect(encryptSecret(s)).toBe(`plain:${s}`);
    expect(decryptSecret(`plain:${s}`)).toBe(s);
  });
});

describe('Phase 7 — Two-factor authentication', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let alice: ReturnType<typeof request.agent>;
  let bob: ReturnType<typeof request.agent>;
  let secret: string;
  let backupCodes: string[];
  const PASSWORD = 'TestPassword@2026!';

  const login = (email: string) =>
    request(app).post('/api/auth/login').send({ identifier: email, password: PASSWORD });

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-2fa-'));
    const testDb = await createTestDatabase();
    db = testDb.db;
    cleanupDb = testDb.cleanup;
    const config: AppConfig = {
      port: 0, nodeEnv: 'test',
      appOrigin: 'http://localhost:5173', appPublicUrl: 'http://localhost:5173',
      databaseUrl: testDb.databaseUrl,
      storageDir: path.join(tmpDir, 'storage'), backupDir: path.join(tmpDir, 'backups'),
      sessionIdleMinutes: 480, sessionMaxHours: 24, maxFailedLogins: 5, lockoutMinutes: 15,
      cookieSecure: false,
      seedAdminUsername: 'superadmin', seedAdminEmail: 'superadmin@example.co.uk',
      seedAdminPassword: PASSWORD,
      stripeSecretKey: '', stripeWebhookSecret: '', stripePrices: {},
      platformAdminEmails: [], appSecret: 'test-app-secret-for-2fa',
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);

    const signup = async (company: string, name: string, email: string) => {
      const agent = request.agent(app);
      const res = await agent.post('/api/auth/signup')
        .send({ companyName: company, fullName: name, email, password: PASSWORD });
      expect(res.status).toBe(201);
      return agent;
    };
    alice = await signup('Alpha Care Ltd', 'Alice Alpha', 'alice@alpha.example.co.uk');
    bob = await signup('Beta Care Ltd', 'Bob Beta', 'bob@beta.example.co.uk');
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('setup requires the correct password and does not activate 2FA yet', async () => {
    const bad = await alice.post('/api/auth/2fa/setup').send({ password: 'wrong-password' });
    expect(bad.status).toBe(400);

    const res = await alice.post('/api/auth/2fa/setup').send({ password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.setupKey).toMatch(/^[A-Z2-7 ]+$/);
    expect(res.body.otpauthUri).toContain('otpauth://totp/');
    secret = res.body.secret;

    const status = await alice.get('/api/auth/2fa/status');
    expect(status.body.enabled).toBe(false);

    // Login still works with password only until confirmed.
    const plain = await login('alice@alpha.example.co.uk');
    expect(plain.status).toBe(200);
    expect(plain.body.user).toBeTruthy();
    expect(plain.headers['set-cookie']).toBeTruthy();
  });

  it('enable rejects a wrong code, then activates and issues 8 backup codes', async () => {
    const wrong = await alice.post('/api/auth/2fa/enable').send({ code: '000000' });
    // 000000 could theoretically be valid; only assert failure when it is not the real code.
    if (totpCode(secret) !== '000000') expect(wrong.status).toBe(400);

    const res = await alice.post('/api/auth/2fa/enable').send({ code: totpCode(secret) });
    expect(res.status).toBe(200);
    backupCodes = res.body.backupCodes;
    expect(backupCodes).toHaveLength(8);
    expect(new Set(backupCodes).size).toBe(8);

    const status = await alice.get('/api/auth/2fa/status');
    expect(status.body.enabled).toBe(true);
    expect(status.body.backupCodesRemaining).toBe(8);

    // Secret is encrypted at rest, backup codes hashed.
    const row = await db.prepare(
      `SELECT two_factor_secret FROM users WHERE email = 'alice@alpha.example.co.uk'`
    ).get() as { two_factor_secret: string };
    expect(row.two_factor_secret.startsWith('enc:v1:')).toBe(true);
    expect(row.two_factor_secret).not.toContain(secret);
    const hashes = await db.prepare(
      `SELECT code_hash FROM two_factor_backup_codes`
    ).all() as { code_hash: string }[];
    for (const h of hashes) expect(backupCodes).not.toContain(h.code_hash);
  });

  it('login is blocked without the code: challenge issued, no session cookie', async () => {
    const res = await login('alice@alpha.example.co.uk');
    expect(res.status).toBe(200);
    expect(res.body.twoFactorRequired).toBe(true);
    expect(res.body.challengeToken).toBeTruthy();
    expect(res.body.user).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('wrong code is rejected and audited; correct code signs in', async () => {
    const first = await login('alice@alpha.example.co.uk');
    const token = first.body.challengeToken;
    const wrongCode = totpCode(secret) === '111111' ? '222222' : '111111';
    const wrong = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: token, code: wrongCode });
    expect(wrong.status).toBe(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();

    // Next step's code (within ±1 window, not the replayed enable step).
    const res = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: token, code: totpCode(secret, Date.now() + 30000) });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('alice@alpha.example.co.uk');
    expect(res.body.user.twoFactorEnabled).toBe(true);
    expect(res.headers['set-cookie']).toBeTruthy();

    const audits = await db.prepare(
      `SELECT action FROM audit_logs WHERE action LIKE 'LOGIN_2FA%' OR action = 'TWO_FACTOR_ENABLED'`
    ).all() as { action: string }[];
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('TWO_FACTOR_ENABLED');
    expect(actions).toContain('LOGIN_2FA_FAILED');
    expect(actions).toContain('LOGIN_2FA_SUCCESS');
  });

  it('a used TOTP code cannot be replayed', async () => {
    const first = await login('alice@alpha.example.co.uk');
    const replay = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: first.body.challengeToken, code: totpCode(secret, Date.now() + 30000) });
    expect(replay.status).toBe(401);
  });

  it('backup code signs in once, then is dead', async () => {
    const first = await login('alice@alpha.example.co.uk');
    const res = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: first.body.challengeToken, code: backupCodes[0] });
    expect(res.status).toBe(200);
    expect(res.body.user).toBeTruthy();

    const second = await login('alice@alpha.example.co.uk');
    const reuse = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: second.body.challengeToken, code: backupCodes[0] });
    expect(reuse.status).toBe(401);

    const status = await alice.get('/api/auth/2fa/status');
    expect(status.body.backupCodesRemaining).toBe(7);
  });

  it('challenge dies after 5 wrong attempts', async () => {
    const first = await login('alice@alpha.example.co.uk');
    const token = first.body.challengeToken;
    const wrongCode = totpCode(secret) === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login/2fa')
        .send({ challengeToken: token, code: wrongCode });
      expect(r.status).toBe(401);
    }
    const after = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: token, code: backupCodes[1] });
    expect(after.status).toBe(401);
  });

  it('cross-tenant: Bob cannot see or affect Alice 2FA; his login is unaffected', async () => {
    const bobStatus = await bob.get('/api/auth/2fa/status');
    expect(bobStatus.body.enabled).toBe(false);
    expect(bobStatus.body.backupCodesRemaining).toBe(0);

    const bobLogin = await login('bob@beta.example.co.uk');
    expect(bobLogin.status).toBe(200);
    expect(bobLogin.body.user).toBeTruthy();
    expect(bobLogin.body.twoFactorRequired).toBeUndefined();

    // Alice's backup code does not work for a challenge belonging to nobody/Bob.
    const fake = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: 'x'.repeat(43), code: backupCodes[1] });
    expect(fake.status).toBe(401);
  });

  it('company policy: require 2FA for admins flags Bob and blocks disable for Alice', async () => {
    const put = await alice.put('/api/admin/settings')
      .send({ require_two_factor_admins: true });
    expect(put.status).toBe(200);

    // Alice (owner, 2FA on) cannot disable while policy is on.
    const disable = await alice.post('/api/auth/2fa/disable')
      .send({ password: PASSWORD, code: backupCodes[1] });
    expect(disable.status).toBe(403);

    // Bob turns the policy on in his company: he is flagged as required.
    await bob.put('/api/admin/settings').send({ require_two_factor_admins: true });
    const bobStatus = await bob.get('/api/auth/2fa/status');
    expect(bobStatus.body.requiredByCompany).toBe(true);
    const me = await bob.get('/api/auth/me');
    expect(me.body.user.twoFactorSetupRequired).toBe(true);

    await alice.put('/api/admin/settings').send({ require_two_factor_admins: false });
  });

  it('regenerate backup codes invalidates the old set', async () => {
    const res = await alice.post('/api/auth/2fa/backup-codes')
      .send({ password: PASSWORD, code: backupCodes[2] });
    expect(res.status).toBe(200);
    const fresh: string[] = res.body.backupCodes;
    expect(fresh).toHaveLength(8);

    const first = await login('alice@alpha.example.co.uk');
    const oldCode = await request(app).post('/api/auth/login/2fa')
      .send({ challengeToken: first.body.challengeToken, code: backupCodes[3] });
    expect(oldCode.status).toBe(401);
    backupCodes = fresh;
  });

  it('disable requires password + code, then password-only login works again', async () => {
    const badPassword = await alice.post('/api/auth/2fa/disable')
      .send({ password: 'wrong-password', code: backupCodes[0] });
    expect(badPassword.status).toBe(400);

    const badCode = await alice.post('/api/auth/2fa/disable')
      .send({ password: PASSWORD, code: 'ZZZZZ-ZZZZZ' });
    expect(badCode.status).toBe(400);

    const res = await alice.post('/api/auth/2fa/disable')
      .send({ password: PASSWORD, code: backupCodes[0] });
    expect(res.status).toBe(200);

    const status = await alice.get('/api/auth/2fa/status');
    expect(status.body.enabled).toBe(false);
    expect(status.body.backupCodesRemaining).toBe(0);

    const plain = await login('alice@alpha.example.co.uk');
    expect(plain.status).toBe(200);
    expect(plain.body.user).toBeTruthy();

    const audits = await db.prepare(
      `SELECT action FROM audit_logs WHERE action = 'TWO_FACTOR_DISABLED'`
    ).all() as { action: string }[];
    expect(audits.length).toBeGreaterThan(0);
  });
});
