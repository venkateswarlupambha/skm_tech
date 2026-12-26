import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DB } from '../src/db/database.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { AppConfig } from '../src/config/env.js';
import { ensureStorageBuckets } from '../src/storage/fileStorage.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const WEBHOOK_SECRET = 'whsec_test_phase3';

function sign(payload: string): string {
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${payload}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

describe('Phase 3 — Multi-company SaaS, tenant isolation & Stripe billing (demo mode)', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let config: AppConfig;
  let adminAgent: ReturnType<typeof request.agent>; // default company admin
  let aAgent: ReturnType<typeof request.agent>; // Alpha owner
  let bAgent: ReturnType<typeof request.agent>; // Beta owner
  let aCompanyId: number;
  let bCompanyId: number;
  let aEmployeeId: number;
  let bEmployeeId: number;
  let bDocumentId: number;
  let bPayslipId: number;
  let bCandidateId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-phase3-'));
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
      // Demo billing: no secret key. Webhook secret set so signature
      // verification is exercised exactly as in live mode.
      stripeSecretKey: '',
      stripeWebhookSecret: WEBHOOK_SECRET,
      stripePrices: {
        starter_monthly: 'price_test_starter_monthly',
        starter_annual: 'price_test_starter_annual',
        growth_monthly: 'price_test_growth_monthly',
        growth_annual: 'price_test_growth_annual',
        business_monthly: 'price_test_business_monthly',
        business_annual: 'price_test_business_annual',
      },
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);
    adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ identifier: 'superadmin', password: 'ChangeMe@Team2026!' });
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('public pricing endpoint lists plans with trial', async () => {
    const res = await request(app).get('/api/billing/plans');
    expect(res.status).toBe(200);
    expect(res.body.trialDays).toBe(14);
    const starter = res.body.plans.find((p: any) => p.id === 'starter');
    expect(starter.annualPriceGbp).toBe(3.99);
    expect(starter.monthlyPriceGbp).toBe(4.79);
    expect(starter.employeeLimit).toBe(25);
    expect(res.body.plans.find((p: any) => p.id === 'business').employeeLimit).toBeNull();
  });

  it('signup creates isolated company + owner on Growth trial with UK defaults', async () => {
    aAgent = request.agent(app);
    const res = await aAgent.post('/api/auth/signup').send({
      companyName: 'Alpha Care Ltd',
      fullName: 'Alice Alpha',
      email: 'alice@alpha.example.co.uk',
      password: 'AlphaPass2026',
      brandColor: '#0f766e',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.roleName).toBe('owner');
    expect(res.body.company.name).toBe('Alpha Care Ltd');
    expect(res.body.company.plan).toBe('growth');
    expect(res.body.company.subscriptionStatus).toBe('trialing');
    expect(res.body.company.trialEndsAt).toBeTruthy();
    aCompanyId = res.body.company.id;

    const me = await aAgent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.company.id).toBe(aCompanyId);
    expect(me.body.user.companyId).toBe(aCompanyId);

    // UK defaults seeded for the new company only
    const counts = await db.prepare(
      `SELECT
         (SELECT COUNT(*) FROM departments WHERE company_id = ?) AS depts,
         (SELECT COUNT(*) FROM leave_types WHERE company_id = ?) AS leave_types,
         (SELECT COUNT(*) FROM document_categories WHERE company_id = ?) AS doc_cats,
         (SELECT COUNT(*) FROM holidays WHERE company_id = ?) AS holidays`
    ).get(aCompanyId, aCompanyId, aCompanyId, aCompanyId) as any;
    expect(Number(counts.depts)).toBeGreaterThan(0);
    expect(Number(counts.leave_types)).toBeGreaterThan(0);
    expect(Number(counts.doc_cats)).toBeGreaterThan(0);
    expect(Number(counts.holidays)).toBeGreaterThan(0);

    bAgent = request.agent(app);
    const resB = await bAgent.post('/api/auth/signup').send({
      companyName: 'Beta Logistics Ltd',
      fullName: 'Brian Beta',
      email: 'brian@beta.example.co.uk',
      password: 'BetaPass2026',
    });
    expect(resB.status).toBe(201);
    bCompanyId = resB.body.company.id;
    expect(bCompanyId).not.toBe(aCompanyId);
  });

  it('signup rejects duplicate email and weak passwords', async () => {
    const dup = await request(app).post('/api/auth/signup').send({
      companyName: 'Copycat Ltd', fullName: 'Copy Cat',
      email: 'alice@alpha.example.co.uk', password: 'CopyPass2026',
    });
    expect(dup.status).toBe(409);
    const weak = await request(app).post('/api/auth/signup').send({
      companyName: 'Weak Ltd', fullName: 'Weak Pass',
      email: 'weak@example.co.uk', password: 'short',
    });
    expect(weak.status).toBe(400);
  });

  it('each company creates its own employee/document/payslip/candidate', async () => {
    const hireA = await aAgent.post('/api/employees').send({
      employeeCode: 'ALP-001', fullName: 'Anna Alpha', email: 'anna@alpha.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-05',
    });
    expect(hireA.status, JSON.stringify(hireA.body)).toBe(201);
    aEmployeeId = hireA.body.employee.id;

    const hireB = await bAgent.post('/api/employees').send({
      employeeCode: 'ALP-001', // same code as Alpha: allowed per-company
      fullName: 'Ben Beta', email: 'ben@beta.example.co.uk',
      createAccount: false, jobTitle: 'Driver', startDate: '2026-01-05',
    });
    expect(hireB.status).toBe(201);
    bEmployeeId = hireB.body.employee.id;

    const doc = await bAgent.post('/api/documents/upload')
      .field('scope', 'employee')
      .field('ownerEmployeeId', String(bEmployeeId))
      .field('title', 'Beta secret contract')
      .attach('files', Buffer.from('beta contract'), 'beta-contract.txt');
    expect(doc.status).toBe(201);
    bDocumentId = doc.body.ids?.[0] ?? doc.body.createdIds?.[0] ?? doc.body.id;
    expect(bDocumentId).toBeTruthy();

    const pay = await bAgent.post('/api/payslips/upload')
      .field('employeeId', String(bEmployeeId))
      .field('payMonth', '11')
      .field('payYear', '2026')
      .attach('files', Buffer.from('%PDF-beta'), 'beta-payslip.pdf');
    expect(pay.status).toBe(201);
    bPayslipId = pay.body.createdIds[0];

    const cand = await bAgent.post('/api/hiring/candidates').send({
      fullName: 'Bella Beta Candidate', email: 'bella@beta.example.co.uk', jobTitle: 'Driver',
    });
    expect(cand.status).toBe(201);
    bCandidateId = cand.body.id;
  });

  it('company A cannot read or modify company B data (list + direct id + download)', async () => {
    const list = await aAgent.get('/api/employees');
    expect(list.status).toBe(200);
    const names = JSON.stringify(list.body);
    expect(names).toContain('Anna Alpha');
    expect(names).not.toContain('Ben Beta');

    expect([403, 404]).toContain((await aAgent.get(`/api/employees/${bEmployeeId}`)).status);
    expect([403, 404]).toContain(
      (await aAgent.put(`/api/employees/${bEmployeeId}`).send({ fullName: 'Hacked Name' })).status
    );
    expect([403, 404]).toContain(
      (await aAgent.post(`/api/employees/${bEmployeeId}/lifecycle`).send({ action: 'archive', reason: 'cross-tenant attempt' })).status
    );

    const docs = await aAgent.get('/api/documents');
    expect(JSON.stringify(docs.body)).not.toContain('Beta secret contract');
    expect([403, 404]).toContain((await aAgent.get(`/api/documents/${bDocumentId}/download`)).status);

    const pays = await aAgent.get('/api/payslips');
    expect(JSON.stringify(pays.body)).not.toContain(String(bPayslipId));
    expect([403, 404]).toContain((await aAgent.get(`/api/payslips/${bPayslipId}/download`)).status);

    const overview = await aAgent.get('/api/hiring/overview');
    expect(JSON.stringify(overview.body)).not.toContain('Bella Beta Candidate');
    expect([403, 404]).toContain((await aAgent.get(`/api/hiring/candidates/${bCandidateId}`)).status);
    expect([403, 404]).toContain(
      (await aAgent.put(`/api/hiring/candidates/${bCandidateId}`).send({ stage: 'rejected' })).status
    );

    // Default-company admin is equally isolated from Alpha/Beta
    const adminList = await adminAgent.get('/api/employees');
    expect(JSON.stringify(adminList.body)).not.toContain('Anna Alpha');
  });

  it('settings/branding are isolated per company; public settings use default company', async () => {
    const patch = await bAgent.patch('/api/company').send({ name: 'Beta Logistics Group', brandColor: '#dc2626' });
    expect(patch.status).toBe(200);
    expect(patch.body.company.name).toBe('Beta Logistics Group');

    const aPublic = await aAgent.get('/api/admin/public-settings');
    expect(aPublic.body.companyName).toBe('Alpha Care Ltd');
    expect(aPublic.body.brandColor).toBe('#0f766e');

    const anonPublic = await request(app).get('/api/admin/public-settings');
    expect(anonPublic.body.companyName).not.toContain('Beta');
    expect(anonPublic.body.companyName).not.toContain('Alpha');
  });

  it('export contains only own company and no secrets', async () => {
    const res = await aAgent.get('/api/company/export');
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).toContain('Anna Alpha');
    expect(text).not.toContain('Ben Beta');
    expect(text).not.toContain('Bella Beta');
    expect(text).not.toContain('password_hash');
    expect(text).not.toContain('token_hash');
  });

  it('seat limit blocks employee creation with a clear 403', async () => {
    await db.prepare(`UPDATE companies SET employee_limit = 2 WHERE id = ?`).run(aCompanyId);
    const res = await aAgent.post('/api/employees').send({
      employeeCode: 'ALP-002', fullName: 'Over Limit', email: 'over@alpha.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-06',
    });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toMatch(/limit/i);
    await db.prepare(`UPDATE companies SET employee_limit = 100 WHERE id = ?`).run(aCompanyId);
  });

  it('demo checkout activates subscription and records a demo invoice', async () => {
    const billing = await aAgent.get('/api/company/billing');
    expect(billing.status).toBe(200);
    expect(billing.body.demoMode).toBe(true);
    expect(billing.body.stripeConfigured).toBe(false);
    expect(billing.body.subscriptionStatus).toBe('trialing');
    expect(billing.body.plans).toHaveLength(3);

    const checkout = await aAgent.post('/api/company/billing/checkout').send({ plan: 'starter', interval: 'annual' });
    expect(checkout.status).toBe(200);
    expect(checkout.body.demoMode).toBe(true);
    expect(checkout.body.url).toContain('demo-checkout');
    expect(checkout.body.seats).toBe(2); // owner + Anna

    const info = await aAgent.get(`/api/company/billing/demo-checkout?session=${checkout.body.sessionId}`);
    expect(info.status).toBe(200);
    expect(info.body.plan).toBe('starter');

    const confirm = await aAgent.post('/api/company/billing/demo-checkout/confirm')
      .send({ session: checkout.body.sessionId });
    expect(confirm.status).toBe(200);
    expect(confirm.body.billing.subscriptionStatus).toBe('active');
    expect(confirm.body.billing.plan).toBe('starter');
    expect(confirm.body.billing.employeeLimit).toBe(25);
    expect(confirm.body.billing.invoices[0].amountGbp).toBe(95.76); // 3.99 x 2 seats x 12
    expect(confirm.body.billing.invoices[0].status).toBe('paid');

    const portal = await aAgent.post('/api/company/billing/portal').send({});
    expect(portal.status).toBe(200);
    expect(portal.body.demoMode).toBe(true);

    // Soft plan change allowed in demo mode only
    const planChange = await aAgent.patch('/api/company/plan').send({ plan: 'growth' });
    expect(planChange.status).toBe(200);
    expect(planChange.body.company.employeeLimit).toBe(100);
  });

  it('live mode rejects soft plan change (checkout required)', async () => {
    const liveApp = createApp(db, { ...config, stripeSecretKey: 'sk_test_not_a_real_key' });
    const liveAgent = request.agent(liveApp);
    await liveAgent.post('/api/auth/login').send({ identifier: 'alice@alpha.example.co.uk', password: 'AlphaPass2026' });
    const res = await liveAgent.patch('/api/company/plan').send({ plan: 'business' });
    expect(res.status).toBe(400);
    expect(res.body.checkoutRequired).toBe(true);
    const billing = await liveAgent.get('/api/company/billing');
    expect(billing.body.demoMode).toBe(false);
    expect(billing.body.stripeConfigured).toBe(true);
  });

  it('webhook: signature required, past_due grace, paid recovery, cancel blocks adds, idempotent', async () => {
    await db.prepare(
      `UPDATE companies SET stripe_customer_id = 'cus_test_alpha', stripe_subscription_id = 'sub_test_alpha' WHERE id = ?`
    ).run(aCompanyId);

    const failed = JSON.stringify({
      id: 'evt_test_failed_1', type: 'invoice.payment_failed',
      data: { object: { id: 'in_test_1', customer: 'cus_test_alpha', subscription: 'sub_test_alpha', amount_due: 9576, currency: 'gbp' } },
    });
    // Unsigned is rejected because a webhook secret is configured
    const unsigned = await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').send(failed);
    expect(unsigned.status).toBe(400);

    const signed = await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sign(failed)).send(failed);
    expect(signed.status).toBe(200);
    expect(signed.body.handled).toBe(true);

    let billing = await aAgent.get('/api/company/billing');
    expect(billing.body.subscriptionStatus).toBe('past_due');
    expect(billing.body.warnings.join(' ')).toMatch(/grace/i);

    // Grace: adding within cap still works
    const graceHire = await aAgent.post('/api/employees').send({
      employeeCode: 'ALP-003', fullName: 'Grace Hire', email: 'grace@alpha.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-07',
    });
    expect(graceHire.status).toBe(201);

    // Replay is idempotent
    const replay = await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sign(failed)).send(failed);
    expect(replay.body.duplicate).toBe(true);

    const paid = JSON.stringify({
      id: 'evt_test_paid_1', type: 'invoice.paid',
      data: { object: { id: 'in_test_1', customer: 'cus_test_alpha', subscription: 'sub_test_alpha', amount_paid: 9576, currency: 'gbp', lines: { data: [{ period: { end: Math.floor(Date.now() / 1000) + 86400 * 30 } }] } } },
    });
    await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sign(paid)).send(paid);
    billing = await aAgent.get('/api/company/billing');
    expect(billing.body.subscriptionStatus).toBe('active');

    // Subscription update maps price id -> plan/interval/seats
    const updated = JSON.stringify({
      id: 'evt_test_sub_1', type: 'customer.subscription.updated',
      data: { object: {
        id: 'sub_test_alpha', customer: 'cus_test_alpha', status: 'active',
        metadata: { company_id: String(aCompanyId) },
        items: { data: [{ price: { id: 'price_test_business_monthly' }, quantity: 3, current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30 }] },
      } },
    });
    const updRes = await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sign(updated)).send(updated);
    expect(updRes.status, JSON.stringify(updRes.body)).toBe(200);
    billing = await aAgent.get('/api/company/billing');
    expect(billing.body.plan, JSON.stringify(billing.body)).toBe('business');
    expect(billing.body.interval).toBe('monthly');
    expect(billing.body.employeeLimit).toBeNull();
    expect(billing.body.seats).toBe(3);

    const deleted = JSON.stringify({
      id: 'evt_test_del_1', type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_test_alpha', customer: 'cus_test_alpha', status: 'canceled', metadata: { company_id: String(aCompanyId) } } },
    });
    await request(app).post('/api/billing/webhook')
      .set('Content-Type', 'application/json').set('stripe-signature', sign(deleted)).send(deleted);
    billing = await aAgent.get('/api/company/billing');
    expect(billing.body.subscriptionStatus).toBe('canceled');

    const blocked = await aAgent.post('/api/employees').send({
      employeeCode: 'ALP-004', fullName: 'Blocked Hire', email: 'blocked@alpha.example.co.uk',
      createAccount: false, jobTitle: 'Carer', startDate: '2026-01-08',
    });
    expect(blocked.status).toBe(403);
    expect(JSON.stringify(blocked.body)).toMatch(/canceled/i);
    // Existing login still works
    expect((await aAgent.get('/api/auth/me')).status).toBe(200);
  });

  it('expired trial blocks adding employees but logins keep working', async () => {
    await db.prepare(`UPDATE companies SET trial_ends_at = ? WHERE id = ?`)
      .run(new Date(Date.now() - 86400000).toISOString(), bCompanyId);
    const billing = await bAgent.get('/api/company/billing');
    expect(billing.body.subscriptionStatus).toBe('trial_expired');
    const res = await bAgent.post('/api/employees').send({
      employeeCode: 'BET-002', fullName: 'Late Hire', email: 'late@beta.example.co.uk',
      createAccount: false, jobTitle: 'Driver', startDate: '2026-01-08',
    });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toMatch(/trial/i);
    expect((await bAgent.get('/api/auth/me')).status).toBe(200);
  });

  it('deactivation is owner-only, name-confirmed, and blocks session + login', async () => {
    // Default-company admin is not an owner
    expect((await adminAgent.post('/api/company/deactivate').send({ confirmCompanyName: 'My Company' })).status).toBe(403);
    const wrong = await bAgent.post('/api/company/deactivate').send({ confirmCompanyName: 'Wrong Name' });
    expect(wrong.status).toBe(400);
    const ok = await bAgent.post('/api/company/deactivate').send({ confirmCompanyName: 'Beta Logistics Group' });
    expect(ok.status).toBe(200);
    expect((await bAgent.get('/api/auth/me')).status).toBe(401);
    const login = await request(app).post('/api/auth/login')
      .send({ identifier: 'brian@beta.example.co.uk', password: 'BetaPass2026' });
    expect(login.status).toBe(403);
    // Alpha unaffected
    expect((await aAgent.get('/api/auth/me')).status).toBe(200);
  });
});
