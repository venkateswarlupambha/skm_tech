import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DB, checkRlsEnforcement, createDatabase, runWithTenant } from '../src/db/database.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { AppConfig } from '../src/config/env.js';
import { ensureStorageBuckets } from '../src/storage/fileStorage.js';
import { createTestDatabase } from './helpers/testDatabase.js';

/**
 * RLS proof: the app connects as a dedicated NON-OWNER role (skm_app,
 * no BYPASSRLS), so Postgres policies are genuinely enforced — not just
 * app-layer company_id filters. Raw SQL bypassing the app must still be
 * unable to read/write another tenant's rows, and unset context fails closed.
 */
describe('Phase 5 — Postgres Row-Level Security (non-owner app role)', () => {
  let tmpDir: string;
  let ownerDb: DB;
  let appDb: DB;
  let cleanupDb: () => Promise<void>;
  let config: AppConfig;
  let companyA: number;
  let companyB: number;
  let employeeA: number;
  let employeeB: number;
  let schema: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-rls-'));
    const testDb = await createTestDatabase();
    ownerDb = testDb.db;
    cleanupDb = testDb.cleanup;
    schema = new URL(testDb.databaseUrl).searchParams.get('options')!.match(/search_path=(\w+)/)![1];
    config = {
      port: 0, nodeEnv: 'test',
      appOrigin: 'http://localhost:5173', appPublicUrl: 'http://localhost:5173',
      databaseUrl: testDb.databaseUrl,
      storageDir: path.join(tmpDir, 'storage'), backupDir: path.join(tmpDir, 'backups'),
      sessionIdleMinutes: 480, sessionMaxHours: 24, maxFailedLogins: 5, lockoutMinutes: 15,
      cookieSecure: false,
      seedAdminUsername: 'superadmin', seedAdminEmail: 'superadmin@teamware.local',
      seedAdminPassword: 'ChangeMe@Team2026!',
      stripeSecretKey: '', stripeWebhookSecret: 'whsec_rls_test',
      stripePrices: {
        starter_monthly: '', starter_annual: '', growth_monthly: '',
        growth_annual: '', business_monthly: '', business_annual: '',
      },
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(ownerDb, config);
    const ownerApp = createApp(ownerDb, config);

    const a = request.agent(ownerApp);
    const signupA = await a.post('/api/auth/signup').send({
      companyName: 'RLS Alpha Ltd', fullName: 'Amy Alpha',
      email: 'amy@rls-alpha.example.co.uk', password: 'AlphaPass2026',
    });
    expect(signupA.status).toBe(201);
    companyA = signupA.body.company.id;
    const hireA = await a.post('/api/employees').send({
      employeeCode: 'A-001', fullName: 'Anna Alpha', email: 'anna@rls-alpha.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-05',
    });
    expect(hireA.status).toBe(201);
    employeeA = hireA.body.employee.id;

    const b = request.agent(ownerApp);
    const signupB = await b.post('/api/auth/signup').send({
      companyName: 'RLS Beta Ltd', fullName: 'Ben Beta',
      email: 'ben@rls-beta.example.co.uk', password: 'BetaPass2026',
    });
    expect(signupB.status).toBe(201);
    companyB = signupB.body.company.id;
    const hireB = await b.post('/api/employees').send({
      employeeCode: 'B-001', fullName: 'Beth Beta', email: 'beth@rls-beta.example.co.uk',
      createAccount: false, jobTitle: 'Driver', startDate: '2026-01-05',
    });
    expect(hireB.status).toBe(201);
    employeeB = hireB.body.employee.id;

    // Dedicated non-owner app role, exactly as README instructs for Supabase.
    await ownerDb.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'skm_app') THEN
          CREATE ROLE skm_app LOGIN PASSWORD 'skm_app_test_password' NOSUPERUSER NOBYPASSRLS;
        ELSE
          ALTER ROLE skm_app LOGIN PASSWORD 'skm_app_test_password' NOSUPERUSER NOBYPASSRLS;
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA "${schema}" TO skm_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO skm_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO skm_app;
    `);

    const appUrl = new URL(testDb.databaseUrl);
    appUrl.username = 'skm_app';
    appUrl.password = 'skm_app_test_password';
    appDb = createDatabase(appUrl.toString());
  });

  afterAll(async () => {
    await appDb.close();
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('policies are enabled + forced on tenant tables', async () => {
    const rows = await ownerDb.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = ?)
         AND relname IN ('employees','users','documents','payslips','companies','candidates','app_settings')`,
      [schema]
    );
    expect(rows.length).toBe(7);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true);
      expect(r.relforcerowsecurity, r.relname).toBe(true);
    }
    const policies = await ownerDb.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM pg_policies WHERE schemaname = ? AND policyname = 'tenant_isolation'`,
      [schema]
    );
    expect(policies[0].count).toBeGreaterThanOrEqual(44);
  });

  it('startup check: owner/superuser connection warns (not enforced), app role enforced', async () => {
    const ownerStatus = await checkRlsEnforcement(ownerDb);
    expect(ownerStatus.enforced).toBe(false); // local test owner is superuser
    const appStatus = await checkRlsEnforcement(appDb);
    expect(appStatus.role).toBe('skm_app');
    expect(appStatus.isSuperuser).toBe(false);
    expect(appStatus.bypassRls).toBe(false);
    expect(appStatus.enforced).toBe(true);
  });

  it('raw SQL with company A context cannot read/update/delete company B rows', async () => {
    const client = await appDb.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_company_id', $1, true), set_config('app.bypass_rls', 'off', true)`, [String(companyA)]);

      const seen = await client.query('SELECT id, full_name FROM employees ORDER BY id');
      expect(seen.rows.some((r: any) => r.id === employeeA)).toBe(true);
      expect(seen.rows.some((r: any) => r.id === employeeB)).toBe(false);

      const upd = await client.query(`UPDATE employees SET full_name = 'Hacked' WHERE id = $1`, [employeeB]);
      expect(upd.rowCount).toBe(0);
      const del = await client.query(`DELETE FROM employees WHERE id = $1`, [employeeB]);
      expect(del.rowCount).toBe(0);
      await client.query('COMMIT');

      // Inserting a row for another company is rejected by WITH CHECK.
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_company_id', $1, true), set_config('app.bypass_rls', 'off', true)`, [String(companyA)]);
      await expect(
        client.query(
          `INSERT INTO employees (company_id, employee_code, full_name, email, created_at, updated_at)
           VALUES ($1, 'EVIL-1', 'Eve Evil', 'eve@example.co.uk', NOW()::text, NOW()::text)`,
          [companyB]
        )
      ).rejects.toThrow(/row-level security/i);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('unset context fails closed; explicit bypass sees all (allowlisted paths only)', async () => {
    const client = await appDb.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_company_id', '', true), set_config('app.bypass_rls', 'off', true)`);
      const none = await client.query('SELECT id FROM employees');
      expect(none.rows).toHaveLength(0);
      const noCompanies = await client.query('SELECT id FROM companies');
      expect(noCompanies.rows).toHaveLength(0);
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.bypass_rls', 'on', true)`);
      const all = await client.query('SELECT id FROM employees WHERE id IN ($1, $2)', [employeeA, employeeB]);
      expect(all.rows).toHaveLength(2);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    // App-layer DB access without any context also fails closed.
    const rows = await appDb.prepare(`SELECT id FROM employees WHERE id = ?`).all(employeeA);
    expect(rows).toHaveLength(0);
    // …and with tenant context it works.
    const mine = await runWithTenant(companyA, () =>
      appDb.prepare(`SELECT id FROM employees WHERE id = ?`).all(employeeA)
    );
    expect(mine).toHaveLength(1);
  });

  it('whole app works as skm_app: login, tenant queries, signup, webhook', async () => {
    const app = createApp(appDb, config);
    const agent = request.agent(app);

    const login = await agent.post('/api/auth/login').send({
      identifier: 'amy@rls-alpha.example.co.uk', password: 'AlphaPass2026',
    });
    expect(login.status, JSON.stringify(login.body)).toBe(200);

    const people = await agent.get('/api/employees');
    expect(people.status).toBe(200);
    const names = JSON.stringify(people.body);
    expect(names).toContain('Anna Alpha');
    expect(names).not.toContain('Beth Beta');

    const dash = await agent.get('/api/dashboard/admin');
    expect(dash.status).toBe(200);

    const helpTour = await agent.post('/api/auth/tour-complete').send({});
    expect(helpTour.status).toBe(200);

    // Signup (allowlisted bypass) creates a brand-new company as app role.
    const c = request.agent(app);
    const signupC = await c.post('/api/auth/signup').send({
      companyName: 'RLS Gamma Ltd', fullName: 'Gail Gamma',
      email: 'gail@rls-gamma.example.co.uk', password: 'GammaPass2026',
    });
    expect(signupC.status, JSON.stringify(signupC.body)).toBe(201);

    // Signed Stripe webhook resolves the company under bypass, writes under
    // that company's tenant context — all as the non-owner app role.
    await ownerDb.prepare(
      `UPDATE companies SET stripe_customer_id = 'cus_rls_alpha', stripe_subscription_id = 'sub_rls_alpha' WHERE id = ?`
    ).run(companyA);
    const payload = JSON.stringify({
      id: 'evt_rls_failed_1', type: 'invoice.payment_failed',
      data: { object: { id: 'in_rls_1', customer: 'cus_rls_alpha', subscription: 'sub_rls_alpha', amount_due: 699, currency: 'gbp' } },
    });
    const t = Math.floor(Date.now() / 1000);
    const sig = `t=${t},v1=${crypto.createHmac('sha256', 'whsec_rls_test').update(`${t}.${payload}`).digest('hex')}`;
    const hook = await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sig).send(payload);
    expect(hook.status, JSON.stringify(hook.body)).toBe(200);
    expect(hook.body.handled).toBe(true);
    expect(hook.body.companyId).toBe(companyA);

    // Public branding (signed out) still works.
    const pub = await request(app).get('/api/admin/public-settings');
    expect(pub.status).toBe(200);
    expect(pub.body.companyName).toBeTruthy();
  });
});
