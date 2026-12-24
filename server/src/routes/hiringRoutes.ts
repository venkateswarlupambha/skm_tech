import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { hashPassword } from '../utils/crypto.js';
import { isAdminRole, requireAdmin, requireAuth, requireStrictAdmin, AuthUser } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins } from '../services/notificationService.js';
import { getAllSettings } from '../services/settingsService.js';
import { sendEmail } from '../services/mailService.js';
import { createAccountLink } from '../services/inviteService.js';
import { generateOfferLetterPdf } from '../services/offerLetterService.js';
import { storeBuffer } from '../storage/fileStorage.js';
import { checkEmployeeCapacity, planLimitError } from '../services/companyService.js';

export const CANDIDATE_STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'] as const;

const openingSchema = z.object({
  title: z.string().trim().min(2).max(150),
  departmentId: z.number().int().positive().nullable().optional(),
  location: z.string().trim().max(200).optional().default(''),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern', 'temporary']).optional().default('full_time'),
  status: z.enum(['draft', 'open', 'on_hold', 'filled', 'closed']).optional().default('open'),
  openingsCount: z.number().int().min(1).max(1000).optional().default(1),
  salaryMinGbp: z.number().min(0).max(10000000).nullable().optional(),
  salaryMaxGbp: z.number().min(0).max(10000000).nullable().optional(),
  description: z.string().max(5000).optional().default(''),
});

const candidateSchema = z.object({
  openingId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(''),
  jobTitle: z.string().trim().max(150).optional().default(''),
  source: z.string().trim().max(120).optional().default(''),
  stage: z.enum(CANDIDATE_STAGES).optional().default('applied'),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  salaryExpectationGbp: z.number().min(0).max(10000000).nullable().optional(),
  noticePeriod: z.string().trim().max(120).optional().default(''),
  rightToWorkNotes: z.string().trim().max(1000).optional().default(''),
  summary: z.string().max(5000).optional().default(''),
});

const candidateUpdateSchema = candidateSchema.partial().extend({
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().max(200).optional(),
});

const interviewSchema = z.object({
  title: z.string().trim().min(2).max(150).optional().default('Interview'),
  interviewType: z.enum(['phone', 'video', 'in_person', 'assessment', 'other']).optional().default('video'),
  scheduledAt: z.string().min(10).max(40),
  durationMinutes: z.number().int().min(5).max(480).optional().default(60),
  locationOrLink: z.string().trim().max(500).optional().default(''),
  interviewers: z.string().trim().max(500).optional().default(''),
  sendInviteEmail: z.boolean().optional().default(false),
});

const convertSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  employeeCode: z.string().trim().min(2).max(40).optional(),
  jobTitle: z.string().trim().max(150).optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern', 'temporary']).optional(),
  probationMonths: z.number().int().min(0).max(24).nullable().optional(),
  salaryGbp: z.number().min(0).max(10000000).nullable().optional(),
  sendInvite: z.boolean().optional().default(true),
  generateOfferLetter: z.boolean().optional().default(false),
  workLocation: z.string().trim().max(200).optional().default(''),
  noticePeriod: z.string().trim().max(200).optional().default(''),
  hoursPerWeek: z.number().min(0).max(80).nullable().optional(),
});

/** Managers only see candidates/openings for their own department. */
function deptScope(auth: AuthUser): number | null {
  return isAdminRole(auth.roleName) ? null : (auth.departmentId ?? -1);
}

export function createHiringRoutes(db: DB, config: AppConfig): Router {
  const router = Router();

  async function getCandidateScoped(auth: AuthUser, id: number) {
    const cand = await db.prepare(`SELECT * FROM candidates WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as Record<string, unknown> | undefined;
    if (!cand) return null;
    const scope = deptScope(auth);
    if (scope !== null && cand.department_id !== scope) return 'forbidden' as const;
    return cand;
  }

  // Pipeline overview: openings, candidates (with interview/note counts),
  // upcoming interviews, stage counts.
  router.get('/overview', requireAuth, requireAdmin, async (req, res) => {
    const scope = deptScope(req.auth!);
    const cid = req.auth!.companyId;
    const candFilter = scope !== null ? `WHERE c.company_id = ${cid} AND c.department_id = ${scope}` : `WHERE c.company_id = ${cid}`;
    const [openings, candidates, interviews] = await Promise.all([
      db.prepare(
        `SELECT o.*, d.name AS department_name,
                (SELECT COUNT(*) FROM candidates c WHERE c.opening_id = o.id AND c.stage NOT IN ('rejected','withdrawn')) AS candidate_count
         FROM job_openings o LEFT JOIN departments d ON d.id = o.department_id AND d.company_id = o.company_id
         WHERE o.company_id = ${cid} ${scope !== null ? `AND o.department_id = ${scope}` : ''}
         ORDER BY o.created_at DESC`
      ).all(),
      db.prepare(
        `SELECT c.*, d.name AS department_name, o.title AS opening_title,
                (SELECT COUNT(*) FROM candidate_interviews i WHERE i.candidate_id = c.id) AS interview_count,
                (SELECT MIN(i.scheduled_at) FROM candidate_interviews i WHERE i.candidate_id = c.id AND i.status = 'scheduled' AND i.scheduled_at >= ?) AS next_interview_at
         FROM candidates c
         LEFT JOIN departments d ON d.id = c.department_id AND d.company_id = c.company_id
         LEFT JOIN job_openings o ON o.id = c.opening_id AND o.company_id = c.company_id
         ${candFilter}
         ORDER BY c.updated_at DESC LIMIT 500`
      ).all(nowIso()),
      db.prepare(
        `SELECT i.*, c.full_name AS candidate_name, c.email AS candidate_email, c.job_title AS candidate_job_title
         FROM candidate_interviews i JOIN candidates c ON c.id = i.candidate_id AND c.company_id = i.company_id
         WHERE i.company_id = ${cid} AND i.status = 'scheduled' ${scope !== null ? `AND c.department_id = ${scope}` : ''}
         ORDER BY i.scheduled_at ASC LIMIT 100`
      ).all(),
    ]);
    const stageCounts: Record<string, number> = {};
    for (const s of CANDIDATE_STAGES) stageCounts[s] = 0;
    for (const c of candidates as Array<{ stage: string }>) stageCounts[c.stage] = (stageCounts[c.stage] || 0) + 1;
    res.json({ openings, candidates, interviews, stageCounts, stages: CANDIDATE_STAGES });
  });

  router.post('/openings', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const data = openingSchema.parse(req.body);
      const scope = deptScope(req.auth!);
      const departmentId = scope !== null ? scope : (data.departmentId ?? null);
      if (departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(departmentId, req.auth!.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }
      const now = nowIso();
      const r = await db.prepare(
        `INSERT INTO job_openings (company_id, title, department_id, location, employment_type, status, openings_count,
           salary_min_gbp, salary_max_gbp, description, created_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(req.auth!.companyId, data.title, departmentId, data.location, data.employmentType, data.status, data.openingsCount,
        data.salaryMinGbp ?? null, data.salaryMaxGbp ?? null, data.description, req.auth!.userId, now, now);
      await recordAudit(db, {
        actorUserId: req.auth!.userId, action: 'JOB_OPENING_CREATED', entityType: 'job_opening',
        entityId: Number(r.lastInsertRowid), details: `Created job opening "${data.title}"`, ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) { next(err); }
  });

  router.put('/openings/:id', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = openingSchema.partial().parse(req.body);
      const existing = await db.prepare(`SELECT * FROM job_openings WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as Record<string, unknown> | undefined;
      if (!existing) { res.status(404).json({ error: 'Job opening not found' }); return; }
      const scope = deptScope(req.auth!);
      if (scope !== null && existing.department_id !== scope) { res.status(403).json({ error: 'Access denied to this opening' }); return; }
      await db.prepare(
        `UPDATE job_openings SET title = ?, department_id = ?, location = ?, employment_type = ?, status = ?,
           openings_count = ?, salary_min_gbp = ?, salary_max_gbp = ?, description = ?, updated_at = ? WHERE id = ? AND company_id = ?`
      ).run(
        data.title ?? existing.title,
        scope !== null ? scope : (data.departmentId !== undefined ? data.departmentId : existing.department_id),
        data.location ?? existing.location, data.employmentType ?? existing.employment_type,
        data.status ?? existing.status, data.openingsCount ?? existing.openings_count,
        data.salaryMinGbp !== undefined ? data.salaryMinGbp : existing.salary_min_gbp,
        data.salaryMaxGbp !== undefined ? data.salaryMaxGbp : existing.salary_max_gbp,
        data.description ?? existing.description, nowIso(), id, req.auth!.companyId
      );
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  router.post('/candidates', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const data = candidateSchema.parse(req.body);
      const scope = deptScope(req.auth!);
      let departmentId = scope !== null ? scope : (data.departmentId ?? null);
      let jobTitle = data.jobTitle;
      if (data.openingId) {
        const opening = await db.prepare(`SELECT * FROM job_openings WHERE id = ? AND company_id = ?`).get(data.openingId, req.auth!.companyId) as Record<string, unknown> | undefined;
        if (!opening) { res.status(400).json({ error: 'Job opening not found' }); return; }
        if (scope !== null && opening.department_id !== scope) { res.status(403).json({ error: 'Access denied to this opening' }); return; }
        if (departmentId === null) departmentId = (opening.department_id as number | null) ?? null;
        if (!jobTitle) jobTitle = String(opening.title);
      }
      if (departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(departmentId, req.auth!.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }
      const now = nowIso();
      const r = await db.prepare(
        `INSERT INTO candidates (company_id, opening_id, department_id, full_name, email, phone, job_title, source, stage,
           rating, salary_expectation_gbp, notice_period, right_to_work_notes, summary, stage_changed_at,
           created_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(req.auth!.companyId, data.openingId ?? null, departmentId, data.fullName, data.email.toLowerCase(), data.phone, jobTitle,
        data.source, data.stage, data.rating ?? null, data.salaryExpectationGbp ?? null, data.noticePeriod,
        data.rightToWorkNotes, data.summary, now, req.auth!.userId, now, now);
      const id = Number(r.lastInsertRowid);
      await recordAudit(db, {
        actorUserId: req.auth!.userId, action: 'CANDIDATE_CREATED', entityType: 'candidate', entityId: id,
        details: `Added candidate ${data.fullName} for ${jobTitle || 'a role'} (stage: ${data.stage})`, ipAddress: req.ip || '',
      });
      res.status(201).json({ id });
    } catch (err) { next(err); }
  });

  router.get('/candidates/:id', requireAuth, requireAdmin, async (req, res) => {
    const cand = await getCandidateScoped(req.auth!, Number(req.params.id));
    if (!cand) { res.status(404).json({ error: 'Candidate not found' }); return; }
    if (cand === 'forbidden') { res.status(403).json({ error: 'Access denied to this candidate' }); return; }
    const [notes, interviews] = await Promise.all([
      db.prepare(
        `SELECT n.*, COALESCE(e.full_name, u.username, 'System') AS author_name
         FROM candidate_notes n LEFT JOIN users u ON u.id = n.author_user_id AND u.company_id = n.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = n.company_id
         WHERE n.candidate_id = ? AND n.company_id = ? ORDER BY n.created_at DESC`
      ).all(cand.id, req.auth!.companyId),
      db.prepare(`SELECT * FROM candidate_interviews WHERE candidate_id = ? AND company_id = ? ORDER BY scheduled_at DESC`).all(cand.id, req.auth!.companyId),
    ]);
    res.json({ candidate: cand, notes, interviews });
  });

  router.put('/candidates/:id', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = candidateUpdateSchema.parse(req.body);
      const cand = await getCandidateScoped(req.auth!, id);
      if (!cand) { res.status(404).json({ error: 'Candidate not found' }); return; }
      if (cand === 'forbidden') { res.status(403).json({ error: 'Access denied to this candidate' }); return; }
      if (cand.converted_employee_id && data.stage && data.stage !== 'hired') {
        res.status(400).json({ error: 'This candidate has already been converted to an employee' }); return;
      }
      if (data.openingId) {
        const opening = await db.prepare(`SELECT id FROM job_openings WHERE id = ? AND company_id = ?`).get(data.openingId, req.auth!.companyId);
        if (!opening) { res.status(400).json({ error: 'Job opening not found in your company' }); return; }
      }
      if (data.departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId, req.auth!.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }
      const now = nowIso();
      const stageChanged = data.stage && data.stage !== cand.stage;
      await db.prepare(
        `UPDATE candidates SET opening_id = ?, department_id = ?, full_name = ?, email = ?, phone = ?,
           job_title = ?, source = ?, stage = ?, rating = ?, salary_expectation_gbp = ?, notice_period = ?,
           right_to_work_notes = ?, summary = ?, stage_changed_at = ?, updated_at = ? WHERE id = ? AND company_id = ?`
      ).run(
        data.openingId !== undefined ? data.openingId : cand.opening_id,
        deptScope(req.auth!) !== null ? cand.department_id : (data.departmentId !== undefined ? data.departmentId : cand.department_id),
        data.fullName ?? cand.full_name,
        (data.email ?? String(cand.email)).toLowerCase(),
        data.phone ?? cand.phone, data.jobTitle ?? cand.job_title, data.source ?? cand.source,
        data.stage ?? cand.stage,
        data.rating !== undefined ? data.rating : cand.rating,
        data.salaryExpectationGbp !== undefined ? data.salaryExpectationGbp : cand.salary_expectation_gbp,
        data.noticePeriod ?? cand.notice_period, data.rightToWorkNotes ?? cand.right_to_work_notes,
        data.summary ?? cand.summary, stageChanged ? now : cand.stage_changed_at, now, id, req.auth!.companyId
      );
      if (stageChanged) {
        await db.prepare(`INSERT INTO candidate_notes (company_id, candidate_id, author_user_id, note, created_at) VALUES (?, ?, ?, ?, ?)`)
          .run(req.auth!.companyId, id, req.auth!.userId, `Stage changed: ${String(cand.stage).replace(/_/g, ' ')} → ${String(data.stage).replace(/_/g, ' ')}`, now);
        await recordAudit(db, {
          actorUserId: req.auth!.userId, action: 'CANDIDATE_STAGE_CHANGED', entityType: 'candidate', entityId: id,
          details: `${String(cand.full_name)} moved ${String(cand.stage)} → ${String(data.stage)}`, ipAddress: req.ip || '',
        });
      }
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  router.post('/candidates/:id/notes', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const { note } = z.object({ note: z.string().trim().min(1).max(5000) }).parse(req.body);
      const cand = await getCandidateScoped(req.auth!, id);
      if (!cand) { res.status(404).json({ error: 'Candidate not found' }); return; }
      if (cand === 'forbidden') { res.status(403).json({ error: 'Access denied to this candidate' }); return; }
      const r = await db.prepare(`INSERT INTO candidate_notes (company_id, candidate_id, author_user_id, note, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(req.auth!.companyId, id, req.auth!.userId, note, nowIso());
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) { next(err); }
  });

  router.post('/candidates/:id/interviews', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = interviewSchema.parse(req.body);
      const when = new Date(data.scheduledAt);
      if (Number.isNaN(when.getTime())) { res.status(400).json({ error: 'scheduledAt must be a valid date/time' }); return; }
      const cand = await getCandidateScoped(req.auth!, id);
      if (!cand) { res.status(404).json({ error: 'Candidate not found' }); return; }
      if (cand === 'forbidden') { res.status(403).json({ error: 'Access denied to this candidate' }); return; }
      const now = nowIso();
      const r = await db.prepare(
        `INSERT INTO candidate_interviews (company_id, candidate_id, title, interview_type, scheduled_at, duration_minutes,
           location_or_link, interviewers, status, created_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`
      ).run(req.auth!.companyId, id, data.title, data.interviewType, when.toISOString(), data.durationMinutes,
        data.locationOrLink, data.interviewers, req.auth!.userId, now, now);
      // Scheduling an interview moves early-stage candidates forward.
      if (['applied', 'screening'].includes(String(cand.stage))) {
        await db.prepare(`UPDATE candidates SET stage = 'interview', stage_changed_at = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(now, now, id, req.auth!.companyId);
      }
      let emailResult: { sent: boolean; prepared: unknown } | null = null;
      if (data.sendInviteEmail) {
        const settings = await getAllSettings(db, req.auth!.companyId);
        const companyName = String(settings.company_name || 'Your company');
        const whenUk = new Intl.DateTimeFormat('en-GB', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
          hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London',
        }).format(when);
        const result = await sendEmail(config, {
          to: String(cand.email),
          subject: `Interview invitation — ${cand.job_title || 'role'} at ${companyName}`,
          text: [
            `Hello ${String(cand.full_name)},`, '',
            `We would like to invite you to an interview for the ${cand.job_title || 'role'} position at ${companyName}.`, '',
            `When: ${whenUk} (UK time), about ${data.durationMinutes} minutes`,
            `Format: ${data.interviewType.replace(/_/g, ' ')}`,
            data.locationOrLink ? `Where / link: ${data.locationOrLink}` : '',
            data.interviewers ? `You will meet: ${data.interviewers}` : '',
            '', 'Please reply to this email if the time does not work for you.',
            '', `Kind regards,\n${companyName} HR`,
          ].filter(Boolean).join('\n'),
        });
        emailResult = { sent: result.sent, prepared: result.prepared || null };
      }
      await recordAudit(db, {
        actorUserId: req.auth!.userId, action: 'INTERVIEW_SCHEDULED', entityType: 'candidate', entityId: id,
        details: `Scheduled ${data.interviewType} interview for ${String(cand.full_name)} at ${when.toISOString()}`, ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid), email: emailResult });
    } catch (err) { next(err); }
  });

  router.put('/interviews/:id', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z.object({
        status: z.enum(['scheduled', 'completed', 'cancelled', 'no_show']).optional(),
        feedback: z.string().max(5000).optional(),
        rating: z.number().int().min(1).max(5).nullable().optional(),
        scheduledAt: z.string().min(10).max(40).optional(),
      }).parse(req.body);
      const interview = await db.prepare(
        `SELECT i.*, c.department_id, c.full_name AS candidate_name FROM candidate_interviews i
         JOIN candidates c ON c.id = i.candidate_id AND c.company_id = i.company_id WHERE i.id = ? AND i.company_id = ?`
      ).get(id, req.auth!.companyId) as Record<string, unknown> | undefined;
      if (!interview) { res.status(404).json({ error: 'Interview not found' }); return; }
      const scope = deptScope(req.auth!);
      if (scope !== null && interview.department_id !== scope) { res.status(403).json({ error: 'Access denied to this interview' }); return; }
      const when = data.scheduledAt ? new Date(data.scheduledAt) : null;
      if (when && Number.isNaN(when.getTime())) { res.status(400).json({ error: 'scheduledAt must be a valid date/time' }); return; }
      await db.prepare(
        `UPDATE candidate_interviews SET status = ?, feedback = ?, rating = ?, scheduled_at = ?, updated_at = ? WHERE id = ? AND company_id = ?`
      ).run(data.status ?? interview.status, data.feedback ?? interview.feedback,
        data.rating !== undefined ? data.rating : interview.rating,
        when ? when.toISOString() : interview.scheduled_at, nowIso(), id, req.auth!.companyId);
      if (data.feedback?.trim()) {
        await db.prepare(`INSERT INTO candidate_notes (company_id, candidate_id, author_user_id, note, created_at) VALUES (?, ?, ?, ?, ?)`)
          .run(req.auth!.companyId, interview.candidate_id, req.auth!.userId,
            `Interview feedback (${String(interview.title)}): ${data.feedback.trim()}${data.rating ? ` — rating ${data.rating}/5` : ''}`, nowIso());
      }
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  /**
   * Convert a candidate to an employee: creates the employee record and a
   * login account with an unusable random password, then emails the secure
   * set-password invite link (never a plain password). Optionally generates
   * and files the offer-letter PDF.
   */
  router.post('/candidates/:id/convert', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = convertSchema.parse(req.body ?? {});
      const cand = await db.prepare(`SELECT * FROM candidates WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as Record<string, unknown> | undefined;
      if (!cand) { res.status(404).json({ error: 'Candidate not found' }); return; }
      if (cand.converted_employee_id) {
        res.status(400).json({ error: 'Candidate has already been converted', employeeId: cand.converted_employee_id }); return;
      }
      const email = String(cand.email).toLowerCase();
      const clash = await db.prepare(`SELECT id FROM employees WHERE company_id = ? AND lower(email) = ?`).get(req.auth!.companyId, email);
      if (clash) { res.status(400).json({ error: 'An employee with this email already exists' }); return; }
      const userClash = await db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
      if (userClash) { res.status(400).json({ error: 'A login account with this email already exists' }); return; }
      const capacity = await checkEmployeeCapacity(db, req.auth!.companyId, 1);
      if (!capacity.ok) { res.status(403).json({ error: planLimitError(capacity) }); return; }
      if (data.departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId, req.auth!.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }

      const now = nowIso();
      const probationEnd = data.probationMonths
        ? new Date(new Date(`${data.startDate}T00:00:00Z`).setUTCMonth(new Date(`${data.startDate}T00:00:00Z`).getUTCMonth() + data.probationMonths)).toISOString().slice(0, 10)
        : null;

      const { employeeId, userId, username, employeeCode } = await withTransaction(db, async (tx) => {
        const role = await tx.prepare(`SELECT id FROM roles WHERE name = 'employee'`).get() as { id: number } | undefined;
        if (!role) throw new Error('Employee role is missing');
        let uname = email.split('@')[0].replace(/[^a-z0-9._-]/gi, '').toLowerCase() || `candidate${id}`;
        if (await tx.prepare(`SELECT id FROM users WHERE username = ?`).get(uname)) uname = `${uname}${id}`;
        const uRes = await tx.prepare(
          `INSERT INTO users (company_id, username, email, password_hash, role_id, status, must_change_password, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', TRUE, ?, ?)`
        ).run(req.auth!.companyId, uname, email, hashPassword(crypto.randomBytes(32).toString('hex')), role.id, now, now);
        const newUserId = Number(uRes.lastInsertRowid);

        const seq = (await tx.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM employees`).get() as { n: number }).n;
        const empCode = data.employeeCode || `SKM-${String(seq).padStart(4, '0')}`;
        const eRes = await tx.prepare(
          `INSERT INTO employees (
            company_id, user_id, employee_code, full_name, email, phone, department_id, job_title,
            employment_type, employment_status, start_date, probation_end_date,
            onboarding_status, verification_status, admin_notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 'pending', 'not_submitted', ?, ?, ?)`
        ).run(req.auth!.companyId, newUserId, empCode, cand.full_name, email, cand.phone || '',
          data.departmentId !== undefined ? data.departmentId : cand.department_id,
          data.jobTitle || cand.job_title || '', data.employmentType || 'full_time',
          data.startDate, probationEnd, `Converted from candidate pipeline (candidate #${id})`, now, now);
        const newEmpId = Number(eRes.lastInsertRowid);

        const templates = await tx.prepare(
          `SELECT * FROM onboarding_checklist_templates WHERE company_id = ? AND is_active = TRUE ORDER BY sort_order ASC, id ASC`
        ).all(req.auth!.companyId) as Array<{ id: number; title: string; description: string; is_required: boolean; sort_order: number }>;
        for (const tpl of templates) {
          await tx.prepare(
            `INSERT INTO employee_onboarding_items (company_id, employee_id, template_id, title, description, is_required, is_completed, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`
          ).run(req.auth!.companyId, newEmpId, tpl.id, tpl.title, tpl.description, tpl.is_required, tpl.sort_order);
        }
        await tx.prepare(
          `INSERT INTO employment_history (company_id, employee_id, event_type, effective_date, details, actor_user_id, created_at)
           VALUES (?, ?, 'hired', ?, ?, ?, ?)`
        ).run(req.auth!.companyId, newEmpId, data.startDate, `Hired as ${data.jobTitle || cand.job_title || 'Employee'} (${empCode}) via candidate pipeline`, req.auth!.userId, now);
        await tx.prepare(
          `UPDATE candidates SET stage = 'hired', converted_employee_id = ?, stage_changed_at = ?, updated_at = ? WHERE id = ? AND company_id = ?`
        ).run(newEmpId, now, now, id, req.auth!.companyId);
        await tx.prepare(`INSERT INTO candidate_notes (company_id, candidate_id, author_user_id, note, created_at) VALUES (?, ?, ?, ?, ?)`)
          .run(req.auth!.companyId, id, req.auth!.userId, `Converted to employee ${empCode} starting ${data.startDate}`, now);
        await recordAudit(tx, {
          actorUserId: req.auth!.userId, action: 'CANDIDATE_CONVERTED', entityType: 'employee', entityId: newEmpId,
          details: `Converted candidate ${String(cand.full_name)} to employee ${empCode}`, ipAddress: req.ip || '',
        });
        return { employeeId: newEmpId, userId: newUserId, username: uname, employeeCode: empCode };
      });

      const settings = await getAllSettings(db, req.auth!.companyId);
      const companyName = String(settings.company_name || 'Your company');
      let invite: { sent: boolean; prepared: unknown; expiresAt: string } | null = null;
      if (data.sendInvite) {
        const { token, expiresAt } = await createAccountLink(db, {
          userId, employeeId, purpose: 'invite', createdByUserId: req.auth!.userId, ttlHours: 72,
        });
        const inviteUrl = `${(config.appPublicUrl || config.appOrigin || '').replace(/\/$/, '')}/set-password?token=${encodeURIComponent(token)}`;
        const result = await sendEmail(config, {
          to: email,
          subject: `Welcome to ${companyName} — set up your employee portal account`,
          text: [
            `Hello ${String(cand.full_name)},`, '',
            `Congratulations on your new role at ${companyName}! Your employee portal account is ready.`, '',
            'Set your password here (link expires in 72 hours and can be used once):',
            inviteUrl, '',
            `Your username is: ${username}`, '',
            'Please do not share this link with anyone.',
            '', `Kind regards,\n${companyName} HR`,
          ].join('\n'),
        });
        invite = { sent: result.sent, prepared: result.prepared || null, expiresAt };
      }

      let offerDocumentId: number | null = null;
      if (data.generateOfferLetter) {
        const dept = data.departmentId || cand.department_id
          ? await db.prepare(`SELECT name FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId || cand.department_id, req.auth!.companyId) as { name: string } | undefined
          : undefined;
        const pdf = await generateOfferLetterPdf({
          companyName,
          companyAddress: String(settings.company_address || ''),
          companyEmail: String(settings.company_email || ''),
          brandColor: String(settings.brand_color || '#2563eb'),
          employeeName: String(cand.full_name),
          employeeCode,
          jobTitle: data.jobTitle || String(cand.job_title || ''),
          departmentName: dept?.name || null,
          employmentType: data.employmentType || 'full_time',
          startDate: data.startDate,
          salaryGbp: data.salaryGbp ?? (cand.salary_expectation_gbp != null ? Number(cand.salary_expectation_gbp) : null),
          hoursPerWeek: data.hoursPerWeek ?? null,
          workLocation: data.workLocation,
          probationMonths: data.probationMonths ?? null,
          noticePeriod: data.noticePeriod,
          annualLeaveDays: Number(settings.default_annual_leave_days || 20),
        });
        const storedName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.pdf`;
        const storedPath = await storeBuffer(config.storageDir, 'documents', storedName, pdf, 'application/pdf');
        const category = await db.prepare(`SELECT id FROM document_categories WHERE company_id = ? AND name = 'Employment Contract' LIMIT 1`).get(req.auth!.companyId) as { id: number } | undefined;
        const r = await db.prepare(
          `INSERT INTO documents (company_id, title, category_id, folder_name, owner_employee_id, scope, original_filename,
             stored_path, mime_type, file_size, version, document_date, notes, is_private, verification_status,
             uploaded_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'contract', ?, ?, 'application/pdf', ?, 1, ?, ?, 1, 'not_submitted', ?, ?, ?)`
        ).run(req.auth!.companyId, `Offer Letter — ${String(cand.full_name)}`, category?.id ?? null,
          `${data.startDate.slice(0, 4)}/Employment Contract`, employeeId,
          `Offer-Letter-${employeeCode}.pdf`, storedPath, pdf.length, data.startDate,
          'Generated on candidate conversion (summary of terms; full contract issued separately).',
          req.auth!.userId, nowIso(), nowIso());
        offerDocumentId = Number(r.lastInsertRowid);
      }

      await notifyAdmins(db, {
        category: 'hiring', title: 'New employee from pipeline',
        message: `${String(cand.full_name)} (${employeeCode}) starts ${data.startDate}.`,
        linkUrl: `/admin/employees/${employeeId}`,
      }, req.auth!.companyId);
      res.status(201).json({ employeeId, employeeCode, username, invite, offerDocumentId });
    } catch (err) { next(err); }
  });

  return router;
}
