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

describe('Phase 5 — Customer support centre, platform console & error log', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let platformAgent: ReturnType<typeof request.agent>;
  let aAgent: ReturnType<typeof request.agent>;
  let bAgent: ReturnType<typeof request.agent>;
  let ticketId: number;
  let attachmentMessageId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-support-'));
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
      seedAdminEmail: 'superadmin@example.co.uk',
      seedAdminPassword: 'TestPassword@2026!',
      stripeSecretKey: '',
      stripeWebhookSecret: '',
      stripePrices: {},
      platformAdminEmails: ['platform-owner@example.co.uk'],
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);

    const signup = async (companyName: string, fullName: string, email: string) => {
      const agent = request.agent(app);
      const res = await agent.post('/api/auth/signup').send({
        companyName, fullName, email, password: 'TestPassword@2026!',
      });
      expect(res.status).toBe(201);
      return agent;
    };
    platformAgent = await signup('Teamware HQ', 'Platform Owner', 'platform-owner@example.co.uk');
    aAgent = await signup('Alpha Care Ltd', 'Alice Alpha', 'alice@alpha.example.co.uk');
    bAgent = await signup('Beta Care Ltd', 'Bob Beta', 'bob@beta.example.co.uk');
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('customer creates a ticket with attachment and auto-captured context', async () => {
    const res = await aAgent
      .post('/api/support/tickets')
      .field('subject', 'Payslip upload fails')
      .field('category', 'bug')
      .field('priority', 'high')
      .field('description', 'Uploading a payslip PDF shows an error every time.')
      .field('pageUrl', 'http://localhost:5173/payslips')
      .field('browser', 'TestBrowser/1.0')
      .field('appVersion', '1.0.0')
      .attach('attachment', Buffer.from('fake-png'), 'screenshot.png');
    expect(res.status).toBe(201);
    expect(res.body.ticket.ticketNumber).toMatch(/^TW-/);
    ticketId = res.body.ticket.id;

    const list = await aAgent.get('/api/support/tickets');
    expect(list.status).toBe(200);
    expect(list.body.tickets).toHaveLength(1);
    expect(list.body.tickets[0].status).toBe('open');

    const detail = await aAgent.get(`/api/support/tickets/${ticketId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.ticket.pageUrl).toContain('/payslips');
    expect(detail.body.ticket.appVersion).toBe('1.0.0');
    expect(detail.body.messages).toHaveLength(1);
    expect(detail.body.messages[0].hasAttachment).toBe(true);
    attachmentMessageId = detail.body.messages[0].id;
  });

  it('rejects disallowed attachment types', async () => {
    const res = await aAgent
      .post('/api/support/tickets')
      .field('subject', 'Bad file')
      .field('description', 'Trying to attach an executable file here.')
      .attach('attachment', Buffer.from('MZ'), 'evil.exe');
    expect(res.status).toBe(400);
  });

  it("other companies cannot see or download another company's ticket", async () => {
    const list = await bAgent.get('/api/support/tickets');
    expect(list.body.tickets).toHaveLength(0);
    expect((await bAgent.get(`/api/support/tickets/${ticketId}`)).status).toBe(404);
    expect(
      (await bAgent.get(`/api/support/tickets/${ticketId}/messages/${attachmentMessageId}/attachment`)).status
    ).toBe(404);
    const own = await aAgent.get(`/api/support/tickets/${ticketId}/messages/${attachmentMessageId}/attachment`);
    expect(own.status).toBe(200);
  });

  it('company owners who are not platform admins cannot use the console', async () => {
    expect((await bAgent.get('/api/platform/me')).body.isPlatformAdmin).toBe(false);
    expect((await bAgent.get('/api/platform/tickets')).status).toBe(403);
    expect((await bAgent.get(`/api/platform/tickets/${ticketId}`)).status).toBe(403);
    expect((await bAgent.get('/api/platform/errors')).status).toBe(403);
    expect(
      (await bAgent.post(`/api/platform/tickets/${ticketId}/messages`).send({ message: 'sneaky' })).status
    ).toBe(403);
    expect((await request(app).get('/api/platform/tickets')).status).toBe(401);
  });

  it('platform admin sees all tickets with filters and company snapshot; view is audit-logged', async () => {
    expect((await platformAgent.get('/api/platform/me')).body.isPlatformAdmin).toBe(true);
    const list = await platformAgent.get('/api/platform/tickets?search=payslip&priority=high');
    expect(list.status).toBe(200);
    expect(list.body.tickets).toHaveLength(1);
    expect(list.body.tickets[0].companyName).toBe('Alpha Care Ltd');
    expect(list.body.companies.map((c: any) => c.name)).toContain('Alpha Care Ltd');

    const detail = await platformAgent.get(`/api/platform/tickets/${ticketId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.company.plan).toBe('growth');
    expect(detail.body.company.subscriptionStatus).toBe('trialing');
    expect(detail.body.company.createdAt).toBeTruthy();

    const audits = (await db.prepare(
      `SELECT action FROM audit_logs WHERE action LIKE 'PLATFORM_SUPPORT%'`
    ).all()) as Array<{ action: string }>;
    expect(audits.map((a) => a.action)).toContain('PLATFORM_SUPPORT_TICKET_VIEWED');
  });

  it('internal notes stay hidden from the customer; replies notify and set waiting status', async () => {
    const note = await platformAgent
      .post(`/api/platform/tickets/${ticketId}/messages`)
      .field('message', 'Internal: check storage bucket config.')
      .field('internalNote', 'true');
    expect(note.status).toBe(201);

    let detail = await aAgent.get(`/api/support/tickets/${ticketId}`);
    expect(JSON.stringify(detail.body)).not.toContain('Internal: check storage');
    expect(detail.body.ticket.status).toBe('open');

    const reply = await platformAgent
      .post(`/api/platform/tickets/${ticketId}/messages`)
      .field('message', 'Thanks Alice — we found the issue and are fixing it.')
      .field('internalNote', 'false');
    expect(reply.status).toBe(201);

    detail = await aAgent.get(`/api/support/tickets/${ticketId}`);
    expect(detail.body.ticket.status).toBe('waiting_on_customer');
    expect(detail.body.ticket.firstResponseAt).toBeTruthy();
    expect(detail.body.messages.some((m: any) => m.senderKind === 'platform')).toBe(true);
    expect(JSON.stringify(detail.body)).not.toContain('Internal: check storage');

    const notifs = (await db.prepare(
      `SELECT title FROM notifications WHERE category = 'support'`
    ).all()) as Array<{ title: string }>;
    expect(notifs.length).toBeGreaterThan(0);
  });

  it('status changes record resolution; customer reply reopens', async () => {
    const patch = await platformAgent.patch(`/api/platform/tickets/${ticketId}`).send({ status: 'resolved' });
    expect(patch.status).toBe(200);
    let detail = await aAgent.get(`/api/support/tickets/${ticketId}`);
    expect(detail.body.ticket.status).toBe('resolved');
    expect(detail.body.ticket.resolvedAt).toBeTruthy();

    const reply = await aAgent
      .post(`/api/support/tickets/${ticketId}/messages`)
      .field('message', 'Still failing for one employee, please recheck.');
    expect(reply.status).toBe(201);
    detail = await aAgent.get(`/api/support/tickets/${ticketId}`);
    expect(detail.body.ticket.status).toBe('open');
    expect(detail.body.ticket.resolvedAt).toBeNull();
  });

  it('client errors are deduplicated and scrubbed; only platform admins can read them', async () => {
    const payload = {
      message: 'Render crash for alice@alpha.example.co.uk token=supersecretvalue',
      stack: 'Error: boom\n at PayslipsPage (app.js:1:1)',
      pageUrl: 'http://localhost:5173/payslips',
    };
    expect((await aAgent.post('/api/errors/report').send(payload)).status).toBe(200);
    expect((await aAgent.post('/api/errors/report').send(payload)).status).toBe(200);

    const res = await platformAgent.get('/api/platform/errors');
    expect(res.status).toBe(200);
    const row = res.body.errors.find((e: any) => e.message.includes('Render crash'));
    expect(row).toBeTruthy();
    expect(row.occurrenceCount).toBe(2);
    expect(row.message).not.toContain('alice@alpha.example.co.uk');
    expect(row.message).not.toContain('supersecretvalue');
    expect(row.companyName).toBe('Alpha Care Ltd');
    expect(row.stackHash).toBeTruthy();
  });

  it('two-level routing: employee/manager tickets go to their company admin, never the platform console', async () => {
    const makeUser = async (fullName: string, email: string, username: string, roleName: string) => {
      const hire = await aAgent.post('/api/employees').send({
        fullName, email, createAccount: true, username,
        password: 'TestPassword@2026!', roleName, startDate: '2026-01-05',
      });
      expect(hire.status, JSON.stringify(hire.body)).toBe(201);
      const agent = request.agent(app);
      const login = await agent.post('/api/auth/login').send({ identifier: username, password: 'TestPassword@2026!' });
      expect(login.status).toBe(200);
      return agent;
    };
    const employeeAgent = await makeUser('Erin Employee', 'erin@alpha.example.co.uk', 'erin', 'employee');
    const managerAgent = await makeUser('Manny Manager', 'manny@alpha.example.co.uk', 'manny', 'manager');

    for (const agent of [employeeAgent, managerAgent]) {
      const blocked = await agent.post('/api/support/tickets')
        .field('subject', 'App is broken for me')
        .field('description', 'Trying to contact Teamware directly as an employee.');
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('USE_COMPANY_ADMIN_SUPPORT');
      expect((await agent.get('/api/support/tickets')).status).toBe(403);
    }

    // Employee raises an internal ticket for their own owner/admin.
    const internal = await employeeAgent.post('/api/comms/support')
      .field('category', 'IT & Access')
      .field('subject', 'Rota page will not load')
      .field('priority', 'high')
      .field('message', 'The rota page spins forever on my phone since Monday.');
    expect(internal.status).toBe(201);
    const internalId = internal.body.id;

    // Company admin sees it in the internal inbox...
    const inbox = await aAgent.get('/api/comms/support');
    expect(inbox.body.tickets.some((t: any) => t.id === internalId)).toBe(true);
    // ...but it is NOT in the platform console.
    const consoleList = await platformAgent.get('/api/platform/tickets?search=Rota%20page');
    expect(consoleList.body.tickets).toHaveLength(0);

    // Employee cannot escalate their own ticket.
    expect((await employeeAgent.post(`/api/support/escalate/${internalId}`).send({})).status).toBe(403);
    expect((await managerAgent.post(`/api/support/escalate/${internalId}`).send({})).status).toBe(403);

    // Admin adds an internal note, then escalates: note must not be shared.
    const note = await aAgent.post(`/api/comms/support/${internalId}/reply`)
      .field('message', 'Internal only: Erin has raised this three times.')
      .field('isInternalNote', 'true');
    expect(note.status).toBe(201);

    const escalated = await aAgent.post(`/api/support/escalate/${internalId}`)
      .send({ note: 'Multiple staff affected; looks like an app bug.' });
    expect(escalated.status).toBe(201);
    expect(escalated.body.ticket.ticketNumber).toMatch(/^TW-/);

    const afterList = await platformAgent.get('/api/platform/tickets?search=Rota%20page');
    expect(afterList.body.tickets).toHaveLength(1);
    expect(afterList.body.tickets[0].escalatedFromTicketId).toBe(internalId);

    const detail = await platformAgent.get(`/api/platform/tickets/${escalated.body.ticket.id}`);
    expect(detail.status).toBe(200);
    const thread = JSON.stringify(detail.body.messages);
    expect(thread).toContain('rota page spins forever');
    expect(thread).toContain('Multiple staff affected');
    expect(thread).not.toContain('Internal only');

    // Linked both ways; second escalation is refused.
    const internalDetail = await aAgent.get(`/api/comms/support/${internalId}`);
    expect(Number(internalDetail.body.ticket.escalated_platform_ticket_id)).toBe(escalated.body.ticket.id);
    expect((await aAgent.post(`/api/support/escalate/${internalId}`).send({})).status).toBe(409);
  });
});
