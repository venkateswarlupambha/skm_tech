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
import { parseCsv, parseUkDate } from '../src/services/employeeImportService.js';

describe('Phase 2 — Hiring pipeline, historical import, reminders, timeline, acceptance', () => {
  let tmpDir: string;
  let db: DB;
  let cleanupDb: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let adminAgent: ReturnType<typeof request.agent>;
  let openingId: number;
  let candidateId: number;
  let convertedEmployeeId: number;
  let deptId: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamware-phase2-'));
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
    };
    ensureStorageBuckets(config.storageDir);
    await seedDatabase(db, config);
    app = createApp(db, config);
    adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ identifier: 'superadmin', password: 'ChangeMe@Team2026!' });
    const dept = await db.prepare(`SELECT id FROM departments WHERE code = 'OPS'`).get() as { id: number };
    deptId = dept.id;
  });

  afterAll(async () => {
    await cleanupDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('parses CSV with quotes and UK dates', () => {
    expect(parseCsv('a,b\n"Smith, Jane","say ""hi"""')).toEqual([['a', 'b'], ['Smith, Jane', 'say "hi"']]);
    expect(parseUkDate('01/04/2023')).toBe('2023-04-01');
    expect(parseUkDate('2021-01-15')).toBe('2021-01-15');
    expect(parseUkDate('31/02/2023')).toBeNull();
    expect(parseUkDate('2023-13-01')).toBeNull();
  });

  it('creates an opening and candidate, moves stages, notes and interview with feedback', async () => {
    const opening = await adminAgent.post('/api/hiring/openings').send({
      title: 'Care Assistant', departmentId: deptId, location: 'London',
      salaryMinGbp: 24000, salaryMaxGbp: 28000, openingsCount: 2,
    });
    expect(opening.status).toBe(201);
    openingId = opening.body.id;

    const cand = await adminAgent.post('/api/hiring/candidates').send({
      openingId, fullName: 'Amara Osei', email: 'amara@example.co.uk', phone: '07123456789',
      source: 'Indeed', salaryExpectationGbp: 26000, noticePeriod: '2 weeks',
      rightToWorkNotes: 'Share code checked', summary: '3 years care experience',
    });
    expect(cand.status).toBe(201);
    candidateId = cand.body.id;

    const overview = await adminAgent.get('/api/hiring/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.stageCounts.applied).toBe(1);
    expect(overview.body.candidates[0].job_title).toBe('Care Assistant');
    expect(overview.body.candidates[0].department_id).toBe(deptId);

    const note = await adminAgent.post(`/api/hiring/candidates/${candidateId}/notes`).send({ note: 'Strong CV, call this week' });
    expect(note.status).toBe(201);

    const when = new Date(Date.now() + 2 * 86400000).toISOString();
    const interview = await adminAgent.post(`/api/hiring/candidates/${candidateId}/interviews`).send({
      title: 'First interview', interviewType: 'video', scheduledAt: when,
      durationMinutes: 45, locationOrLink: 'https://meet.example/abc', interviewers: 'Priya (HR)',
      sendInviteEmail: true,
    });
    expect(interview.status).toBe(201);
    // No SMTP in tests -> prepared invitation email, no password anywhere
    expect(interview.body.email.sent).toBe(false);
    expect(interview.body.email.prepared.subject).toContain('Interview invitation');
    expect(interview.body.email.prepared.text).toContain('invite you to an interview');
    expect(interview.body.email.prepared.text.toLowerCase()).not.toContain('password');

    // Scheduling moved the candidate to interview stage
    const detail = await adminAgent.get(`/api/hiring/candidates/${candidateId}`);
    expect(detail.body.candidate.stage).toBe('interview');
    expect(detail.body.notes.length).toBeGreaterThanOrEqual(1);
    expect(detail.body.interviews.length).toBe(1);

    const interviewId = detail.body.interviews[0].id;
    const feedback = await adminAgent.put(`/api/hiring/interviews/${interviewId}`).send({
      status: 'completed', feedback: 'Excellent communication, values-led answers', rating: 5,
    });
    expect(feedback.status).toBe(200);

    const move = await adminAgent.put(`/api/hiring/candidates/${candidateId}`).send({ stage: 'offer', rating: 5 });
    expect(move.status).toBe(200);
    const after = await adminAgent.get(`/api/hiring/candidates/${candidateId}`);
    expect(after.body.candidate.stage).toBe('offer');
    expect(after.body.notes.some((n: { note: string }) => n.note.includes('Stage changed'))).toBe(true);
    expect(after.body.notes.some((n: { note: string }) => n.note.includes('Interview feedback'))).toBe(true);
  });

  it('converts candidate to employee with invite link, offer letter and probation date', async () => {
    const res = await adminAgent.post(`/api/hiring/candidates/${candidateId}/convert`).send({
      startDate: '2027-01-04', salaryGbp: 26000, probationMonths: 3,
      sendInvite: true, generateOfferLetter: true, workLocation: 'London', noticePeriod: '1 month',
    });
    expect(res.status).toBe(201);
    convertedEmployeeId = res.body.employeeId;
    expect(res.body.username).toBe('amara');
    expect(res.body.invite.sent).toBe(false); // prepared fallback
    expect(res.body.invite.prepared.text).toContain('/set-password?token=');
    expect(res.body.offerDocumentId).toBeGreaterThan(0);

    const emp = await db.prepare(`SELECT * FROM employees WHERE id = ?`).get(convertedEmployeeId) as Record<string, unknown>;
    expect(emp.full_name).toBe('Amara Osei');
    expect(emp.probation_end_date).toBe('2027-04-04');
    expect(emp.onboarding_status).toBe('pending');

    const onboarding = await db.prepare(`SELECT COUNT(*) AS c FROM employee_onboarding_items WHERE employee_id = ?`).get(convertedEmployeeId) as { c: number };
    expect(onboarding.c).toBeGreaterThan(0);

    const docs = await adminAgent.get(`/api/documents?employeeId=${convertedEmployeeId}`);
    expect(docs.body.documents.some((d: { title: string }) => d.title.includes('Offer Letter'))).toBe(true);

    // Cannot convert twice
    const again = await adminAgent.post(`/api/hiring/candidates/${candidateId}/convert`).send({ startDate: '2027-01-04' });
    expect(again.status).toBe(400);

    // Invite link actually sets the password and logs in
    const token = new URL(res.body.invite.prepared.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
    const accept = await request(app).post('/api/auth/invite/accept').send({ token, newPassword: 'AmaraPass@2027' });
    expect(accept.status).toBe(200);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ identifier: 'amara', password: 'AmaraPass@2027' })).status).toBe(200);
  });

  it('historical CSV import: dry-run reports errors, commit imports valid backdated rows only', async () => {
    const csv = [
      'full_name,email,employee_code,department,job_title,employment_status,start_date,end_date,manager_email',
      'Jane Smith,jane.smith@example.co.uk,HIST-001,Operations,Care Assistant,active,01/04/2023,,',
      'Old Employee,old.employee@example.co.uk,HIST-002,Engineering,Technician,terminated,15/01/2021,31/03/2024,',
      'Ancient Leaver,ancient@example.co.uk,HIST-003,Finance,Bookkeeper,archived,01/06/2019,30/09/2020,jane.smith@example.co.uk',
      'Bad Date,bad.date@example.co.uk,HIST-004,Operations,Assistant,active,32/13/2023,,',
      'Dupe Email,jane.smith@example.co.uk,HIST-005,Operations,Assistant,active,01/01/2024,,',
      'No Dept,no.dept@example.co.uk,HIST-006,Nonexistent Dept,Assistant,active,01/01/2024,,',
      'Existing Email,amara@example.co.uk,HIST-007,Operations,Assistant,active,01/01/2024,,',
    ].join('\n');

    const preview = await adminAgent.post('/api/imports/employees/preview').send({ csvText: csv });
    expect(preview.status).toBe(200);
    expect(preview.body.preview.totalRows).toBe(7);
    expect(preview.body.preview.validRows).toBe(3);
    expect(preview.body.preview.errorRows).toBe(4);
    const errorText = JSON.stringify(preview.body.preview.rows);
    expect(errorText).toContain('not a valid date');
    expect(errorText).toContain('appears more than once');
    expect(errorText).toContain('does not exist');
    expect(errorText).toContain('already exists');
    // Dry-run imported nothing
    const before = await db.prepare(`SELECT COUNT(*) AS c FROM employees WHERE employee_code LIKE 'HIST-%'`).get() as { c: number };
    expect(before.c).toBe(0);

    // rejectOnAnyError stops everything
    const rejected = await adminAgent.post('/api/imports/employees/commit').send({ csvText: csv, rejectOnAnyError: true });
    expect(rejected.status).toBe(400);

    const commit = await adminAgent.post('/api/imports/employees/commit').send({
      csvText: csv, filename: 'history.csv', createAccounts: true,
    });
    expect(commit.status).toBe(201);
    expect(commit.body.imported).toBe(3);
    expect(commit.body.skipped).toBe(4);
    expect(commit.body.createdAccounts).toBe(1); // only Jane is active

    const jane = await db.prepare(`SELECT * FROM employees WHERE employee_code = 'HIST-001'`).get() as Record<string, unknown>;
    expect(jane.start_date).toBe('2023-04-01');
    expect(jane.user_id).not.toBeNull();
    const old = await db.prepare(`SELECT * FROM employees WHERE employee_code = 'HIST-002'`).get() as Record<string, unknown>;
    expect(old.employment_status).toBe('terminated');
    expect(old.end_date).toBe('2024-03-31');
    expect(old.user_id).toBeNull();

    // Backdated history events + manager link from same file
    const history = await db.prepare(
      `SELECT event_type, effective_date FROM employment_history WHERE employee_id = ? ORDER BY effective_date`
    ).all(old.id) as Array<{ event_type: string; effective_date: string }>;
    expect(history).toEqual([
      { event_type: 'hired', effective_date: '2021-01-15' },
      { event_type: 'terminated', effective_date: '2024-03-31' },
    ]);
    const ancient = await db.prepare(`SELECT manager_employee_id FROM employees WHERE employee_code = 'HIST-003'`).get() as { manager_employee_id: number };
    expect(ancient.manager_employee_id).toBe(jane.id);

    const runs = await adminAgent.get('/api/imports/employees/runs');
    expect(runs.body.runs[0].imported_rows).toBe(3);
  });

  it('reminders: visa/probation due items emailed once per window, then deduplicated', async () => {
    const in10 = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const in20 = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
    await db.prepare(`UPDATE employees SET visa_type = 'Skilled Worker', visa_expiry_date = ?, probation_end_date = ? WHERE id = ?`)
      .run(in10, in20, convertedEmployeeId);

    const preview = await adminAgent.get('/api/admin/reminders');
    expect(preview.status).toBe(200);
    const mine = preview.body.due.filter((r: { employeeId: number }) => r.employeeId === convertedEmployeeId);
    expect(mine.map((r: { reminderType: string }) => r.reminderType).sort()).toEqual(['probation_end', 'visa_expiry']);
    expect(mine.every((r: { alreadySent: boolean }) => !r.alreadySent)).toBe(true);

    const run = await adminAgent.post('/api/admin/reminders/run').send({});
    expect(run.status).toBe(200);
    expect(run.body.sent).toBeGreaterThanOrEqual(2);
    expect(run.body.emailed).toBe(0); // no SMTP -> prepared
    expect(run.body.prepared.some((m: { subject: string }) => m.subject.includes('Right-to-work'))).toBe(true);
    expect(run.body.prepared.some((m: { subject: string }) => m.subject.includes('Probation'))).toBe(true);

    const second = await adminAgent.post('/api/admin/reminders/run').send({});
    expect(second.body.sent).toBe(0);
    expect(second.body.skippedAlreadySent).toBeGreaterThanOrEqual(2);

    // Approvals centre surfaces probation + interviews sections
    const approvals = await adminAgent.get('/api/admin/approvals');
    expect(approvals.body.counts).toHaveProperty('probation');
    expect(approvals.body.counts).toHaveProperty('interviews');
    expect(approvals.body.items.probation.some((r: { employee_id: number }) => r.employee_id === convertedEmployeeId)).toBe(true);
  });

  it('employee timeline aggregates history, documents and probation', async () => {
    const res = await adminAgent.get(`/api/employees/${convertedEmployeeId}/timeline`);
    expect(res.status).toBe(200);
    const types = res.body.events.map((e: { type: string }) => e.type);
    expect(types).toContain('employment');
    expect(types).toContain('document'); // offer letter
    expect(types).toContain('probation');
    const dates = res.body.events.map((e: { date: string }) => e.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('typed-name document acceptance requires exact name and is auditable, once per version', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ identifier: 'amara', password: 'AmaraPass@2027' });
    const mine = await agent.get('/api/documents/me');
    const offer = mine.body.documents.find((d: { title: string }) => d.title.includes('Offer Letter'));
    expect(offer).toBeTruthy();
    expect(offer.accepted_at).toBeNull();

    const wrong = await agent.post(`/api/documents/${offer.id}/accept`).send({ typedName: 'Someone Else', confirmed: true });
    expect(wrong.status).toBe(400);

    const ok = await agent.post(`/api/documents/${offer.id}/accept`).send({ typedName: 'amara  osei', confirmed: true });
    expect(ok.status).toBe(200);
    expect(ok.body.alreadyAccepted).toBe(false);
    expect(ok.body.statement).toContain('Offer Letter');

    const again = await agent.post(`/api/documents/${offer.id}/accept`).send({ typedName: 'Amara Osei', confirmed: true });
    expect(again.status).toBe(200);
    expect(again.body.alreadyAccepted).toBe(true);

    const after = await agent.get('/api/documents/me');
    expect(after.body.documents.find((d: { id: number }) => d.id === offer.id).accepted_at).toBeTruthy();

    const list = await adminAgent.get(`/api/documents/${offer.id}/acceptances`);
    expect(list.body.acceptances.length).toBe(1);
    expect(list.body.acceptances[0].employee_name).toBe('Amara Osei');

    const timeline = await adminAgent.get(`/api/employees/${convertedEmployeeId}/timeline`);
    expect(timeline.body.events.some((e: { type: string }) => e.type === 'acceptance')).toBe(true);
  });

  it('manager cannot see candidates from another department', async () => {
    const hire = await adminAgent.post('/api/employees').send({
      employeeCode: 'MGR-001', fullName: 'Manny Manager', email: 'manny@example.co.uk',
      jobTitle: 'Finance Manager', startDate: '2025-01-06', createAccount: true,
      username: 'manny', password: 'Initial@123', roleName: 'manager',
      departmentId: (await db.prepare(`SELECT id FROM departments WHERE code = 'FIN'`).get() as { id: number }).id,
    });
    expect(hire.status).toBe(201);
    const mgr = request.agent(app);
    await mgr.post('/api/auth/login').send({ identifier: 'manny', password: 'Initial@123' });
    const overview = await mgr.get('/api/hiring/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.candidates.some((c: { id: number }) => c.id === candidateId)).toBe(false);
    const detail = await mgr.get(`/api/hiring/candidates/${candidateId}`);
    expect(detail.status).toBe(403);
    // Managers cannot import or convert
    expect((await mgr.post('/api/imports/employees/preview').send({ csvText: 'full_name,email,start_date\nX Y,x@example.co.uk,2020-01-01' })).status).toBe(403);
  });
});
