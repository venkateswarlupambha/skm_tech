import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { requireAdmin, requireAuth, requireStrictAdmin } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { createEmployeeRecord, createEmployeeSchema } from '../services/employeeService.js';

export const CANDIDATE_STAGES = ['new', 'screening', 'interview', 'offer', 'hired', 'rejected'] as const;
const SOURCES = ['referral', 'website', 'linkedin', 'job_board', 'agency', 'walk_in', 'other'] as const;
const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'temporary'] as const;
const JOB_STATUSES = ['draft', 'open', 'on_hold', 'closed', 'filled'] as const;

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optionalMoney = z.number().nonnegative().max(100_000_000).nullable().optional();

const jobSchema = z.object({
  title: z.string().trim().min(2).max(150),
  departmentId: z.number().int().positive().nullable().optional(),
  location: z.string().trim().max(150).optional().default(''),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  openingsCount: z.number().int().min(1).max(500).default(1),
  status: z.enum(JOB_STATUSES).default('open'),
  description: z.string().max(5000).optional().default(''),
  salaryMin: optionalMoney,
  salaryMax: optionalMoney,
  hiringManagerEmployeeId: z.number().int().positive().nullable().optional(),
  targetDate: dateStr.nullable().optional(),
});

const candidateSchema = z.object({
  jobOpeningId: z.number().int().positive().nullable().optional(),
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(200).or(z.literal('')).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  currentTitle: z.string().trim().max(150).optional().default(''),
  experienceYears: z.number().min(0).max(60).nullable().optional(),
  expectedSalary: optionalMoney,
  source: z.enum(SOURCES).default('other'),
  stage: z.enum(CANDIDATE_STAGES).default('new'),
  rating: z.number().int().min(0).max(5).default(0),
  notes: z.string().max(5000).optional().default(''),
});

const stageSchema = z.object({
  stage: z.enum(CANDIDATE_STAGES),
  reason: z.string().trim().max(1000).optional().default(''),
});

const interviewSchema = z.object({
  scheduledAt: z.string().min(10).max(40),
  durationMinutes: z.number().int().min(5).max(480).default(45),
  interviewerEmployeeId: z.number().int().positive().nullable().optional(),
  mode: z.enum(['in_person', 'phone', 'video']).default('video'),
  location: z.string().trim().max(300).optional().default(''),
});

const interviewUpdateSchema = z.object({
  status: z.enum(['scheduled', 'completed', 'cancelled', 'no_show']).optional(),
  feedback: z.string().max(5000).optional(),
  rating: z.number().int().min(0).max(5).optional(),
  scheduledAt: z.string().min(10).max(40).optional(),
});

const convertSchema = createEmployeeSchema
  .pick({
    employeeCode: true,
    departmentId: true,
    jobTitle: true,
    managerEmployeeId: true,
    employmentType: true,
    startDate: true,
    createAccount: true,
    username: true,
    password: true,
    roleName: true,
  })
  .extend({ email: z.string().trim().email().max(200).optional() });

const STAGE_LABEL: Record<string, string> = {
  new: 'New',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
};

function parseId(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function logActivity(db: DB, candidateId: number, type: string, content: string, actorUserId: number | null) {
  await db
    .prepare(
      `INSERT INTO candidate_activities (candidate_id, activity_type, content, actor_user_id, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(candidateId, type, content, actorUserId, nowIso());
}

const CANDIDATE_SELECT = `
  SELECT c.*, j.title AS job_title,
         (SELECT MIN(i.scheduled_at) FROM candidate_interviews i
           WHERE i.candidate_id = c.id AND i.status = 'scheduled' AND i.scheduled_at >= ?) AS next_interview_at
  FROM candidates c
  LEFT JOIN job_openings j ON j.id = c.job_opening_id`;

export function createHiringRoutes(db: DB): Router {
  const router = Router();
  router.use(requireAuth, requireAdmin);

  // ---------- Metrics ----------
  router.get('/summary', async (_req, res) => {
    const now = nowIso();
    const since30 = new Date(Date.now() - 30 * 86400_000).toISOString();
    const since180 = new Date(Date.now() - 180 * 86400_000).toISOString();

    const [jobs, stages, sources, hired30, timeToHire, upcoming, monthly, jobFill] = await Promise.all([
      db.query<{ status: string; n: number }>(`SELECT status, COUNT(*)::int AS n FROM job_openings GROUP BY status`),
      db.query<{ stage: string; n: number }>(`SELECT stage, COUNT(*)::int AS n FROM candidates GROUP BY stage`),
      db.query<{ source: string; total: number; hired: number }>(
        `SELECT source, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE stage = 'hired')::int AS hired
         FROM candidates GROUP BY source ORDER BY total DESC`
      ),
      db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM candidates WHERE stage = 'hired' AND hired_at >= ?`, [since30]),
      db.query<{ days: number | null }>(
        `SELECT AVG(EXTRACT(EPOCH FROM (hired_at::timestamptz - created_at::timestamptz)) / 86400)::float AS days
         FROM candidates WHERE stage = 'hired' AND hired_at IS NOT NULL AND hired_at >= ?`,
        [since180]
      ),
      db.query(
        `SELECT i.id, i.scheduled_at, i.mode, i.duration_minutes, c.id AS candidate_id, c.full_name AS candidate_name,
                j.title AS job_title, e.full_name AS interviewer_name
         FROM candidate_interviews i
         JOIN candidates c ON c.id = i.candidate_id
         LEFT JOIN job_openings j ON j.id = c.job_opening_id
         LEFT JOIN employees e ON e.id = i.interviewer_employee_id
         WHERE i.status = 'scheduled' AND i.scheduled_at >= ?
         ORDER BY i.scheduled_at ASC LIMIT 8`,
        [now]
      ),
      db.query<{ month: string; applied: number; hired: number }>(
        `WITH months AS (
           SELECT to_char(date_trunc('month', NOW()) - (n || ' month')::interval, 'YYYY-MM') AS month
           FROM generate_series(0, 5) AS n
         )
         SELECT m.month,
                (SELECT COUNT(*)::int FROM candidates c WHERE substr(c.created_at, 1, 7) = m.month) AS applied,
                (SELECT COUNT(*)::int FROM candidates c WHERE c.hired_at IS NOT NULL AND substr(c.hired_at, 1, 7) = m.month) AS hired
         FROM months m ORDER BY m.month ASC`
      ),
      db.query(
        `SELECT j.id, j.title, j.openings_count, j.status,
                COUNT(c.id)::int AS candidates,
                COUNT(c.id) FILTER (WHERE c.stage = 'hired')::int AS hired
         FROM job_openings j
         LEFT JOIN candidates c ON c.job_opening_id = j.id
         WHERE j.status IN ('open', 'on_hold')
         GROUP BY j.id ORDER BY j.created_at DESC LIMIT 8`
      ),
    ]);

    const stageCounts = Object.fromEntries(CANDIDATE_STAGES.map((s) => [s, 0])) as Record<string, number>;
    for (const r of stages) stageCounts[r.stage] = r.n;
    const total = Object.values(stageCounts).reduce((a, b) => a + b, 0);
    const active = total - stageCounts.hired - stageCounts.rejected;
    const decided = stageCounts.hired + stageCounts.rejected;
    const offersMade = stageCounts.offer + stageCounts.hired;

    res.json({
      openJobs: jobs.find((j) => j.status === 'open')?.n ?? 0,
      jobStatusCounts: Object.fromEntries(jobs.map((j) => [j.status, j.n])),
      totalCandidates: total,
      activeCandidates: active,
      stageCounts,
      hiredLast30Days: hired30[0]?.n ?? 0,
      avgTimeToHireDays: timeToHire[0]?.days != null ? Math.round(timeToHire[0].days * 10) / 10 : null,
      hireRate: decided > 0 ? Math.round((stageCounts.hired / decided) * 100) : null,
      offerAcceptance: offersMade > 0 ? Math.round((stageCounts.hired / offersMade) * 100) : null,
      sources,
      monthly,
      upcomingInterviews: upcoming,
      jobFill,
    });
  });

  // ---------- Job openings ----------
  router.get('/jobs', async (_req, res) => {
    const jobs = await db.query(
      `SELECT j.*, d.name AS department_name, e.full_name AS hiring_manager_name,
              COUNT(c.id)::int AS candidate_count,
              COUNT(c.id) FILTER (WHERE c.stage NOT IN ('hired', 'rejected'))::int AS active_count,
              COUNT(c.id) FILTER (WHERE c.stage = 'hired')::int AS hired_count
       FROM job_openings j
       LEFT JOIN departments d ON d.id = j.department_id
       LEFT JOIN employees e ON e.id = j.hiring_manager_employee_id
       LEFT JOIN candidates c ON c.job_opening_id = j.id
       GROUP BY j.id, d.name, e.full_name
       ORDER BY CASE j.status WHEN 'open' THEN 0 WHEN 'on_hold' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, j.created_at DESC`
    );
    res.json({ jobs });
  });

  router.post('/jobs', async (req, res, next) => {
    try {
      const d = jobSchema.parse(req.body);
      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO job_openings (title, department_id, location, employment_type, openings_count, status, description,
             salary_min, salary_max, hiring_manager_employee_id, target_date, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.title, d.departmentId ?? null, d.location, d.employmentType, d.openingsCount, d.status, d.description,
          d.salaryMin ?? null, d.salaryMax ?? null, d.hiringManagerEmployeeId ?? null, d.targetDate ?? null,
          req.auth!.userId, now, now
        );
      const id = Number(r.lastInsertRowid);
      await recordAudit(db, {
        actorUserId: req.auth!.userId, action: 'JOB_OPENING_CREATED', entityType: 'job_opening', entityId: id,
        details: `Created job opening "${d.title}"`, ipAddress: req.ip || '',
      });
      res.status(201).json({ job: await db.prepare(`SELECT * FROM job_openings WHERE id = ?`).get(id) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/jobs/:id', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const d = jobSchema.partial().parse(req.body);
      const existing = await db.prepare(`SELECT * FROM job_openings WHERE id = ?`).get(id);
      if (!existing) return void res.status(404).json({ error: 'Job opening not found' });
      const map: Record<string, string> = {
        title: 'title', departmentId: 'department_id', location: 'location', employmentType: 'employment_type',
        openingsCount: 'openings_count', status: 'status', description: 'description', salaryMin: 'salary_min',
        salaryMax: 'salary_max', hiringManagerEmployeeId: 'hiring_manager_employee_id', targetDate: 'target_date',
      };
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const [k, col] of Object.entries(map)) {
        if (k in req.body && (d as Record<string, unknown>)[k] !== undefined) {
          sets.push(`${col} = ?`);
          vals.push((d as Record<string, unknown>)[k]);
        }
      }
      sets.push('updated_at = ?');
      vals.push(nowIso(), id);
      await db.prepare(`UPDATE job_openings SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      res.json({ job: await db.prepare(`SELECT * FROM job_openings WHERE id = ?`).get(id) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/jobs/:id', requireStrictAdmin, async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return void res.status(400).json({ error: 'Invalid id' });
    const r = await db.prepare(`DELETE FROM job_openings WHERE id = ?`).run(id);
    if (!r.changes) return void res.status(404).json({ error: 'Job opening not found' });
    await recordAudit(db, {
      actorUserId: req.auth!.userId, action: 'JOB_OPENING_DELETED', entityType: 'job_opening', entityId: id,
      details: 'Deleted job opening (candidates kept, unlinked)', ipAddress: req.ip || '',
    });
    res.json({ success: true });
  });

  // ---------- Candidates ----------
  router.get('/candidates', async (req, res) => {
    const where: string[] = [];
    const params: unknown[] = [nowIso()];
    const jobId = parseId(String(req.query.jobId ?? ''));
    if (jobId) {
      where.push('c.job_opening_id = ?');
      params.push(jobId);
    }
    const stage = String(req.query.stage ?? '');
    if ((CANDIDATE_STAGES as readonly string[]).includes(stage)) {
      where.push('c.stage = ?');
      params.push(stage);
    }
    const source = String(req.query.source ?? '');
    if ((SOURCES as readonly string[]).includes(source)) {
      where.push('c.source = ?');
      params.push(source);
    }
    const q = String(req.query.q ?? '').trim();
    if (q) {
      where.push('(c.full_name ILIKE ? OR c.email ILIKE ? OR c.current_title ILIKE ?)');
      const like = `%${q.replace(/[%_]/g, '\\$&')}%`;
      params.push(like, like, like);
    }
    const candidates = await db.query(
      `${CANDIDATE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY c.stage_changed_at DESC LIMIT 1000`,
      params
    );
    res.json({ candidates });
  });

  router.get('/candidates/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return void res.status(400).json({ error: 'Invalid id' });
    const candidate = (await db.query(`${CANDIDATE_SELECT} WHERE c.id = ?`, [nowIso(), id]))[0];
    if (!candidate) return void res.status(404).json({ error: 'Candidate not found' });
    const [activities, interviews] = await Promise.all([
      db.query(
        `SELECT a.*, COALESCE(e.full_name, u.username, 'System') AS actor_name
         FROM candidate_activities a
         LEFT JOIN users u ON u.id = a.actor_user_id
         LEFT JOIN employees e ON e.user_id = u.id
         WHERE a.candidate_id = ? ORDER BY a.created_at DESC, a.id DESC`,
        [id]
      ),
      db.query(
        `SELECT i.*, e.full_name AS interviewer_name
         FROM candidate_interviews i
         LEFT JOIN employees e ON e.id = i.interviewer_employee_id
         WHERE i.candidate_id = ? ORDER BY i.scheduled_at DESC`,
        [id]
      ),
    ]);
    res.json({ candidate, activities, interviews });
  });

  router.post('/candidates', async (req, res, next) => {
    try {
      const d = candidateSchema.parse(req.body);
      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO candidates (job_opening_id, full_name, email, phone, current_title, experience_years, expected_salary,
             source, stage, rating, notes, stage_changed_at, hired_at, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.jobOpeningId ?? null, d.fullName, d.email, d.phone, d.currentTitle, d.experienceYears ?? null,
          d.expectedSalary ?? null, d.source, d.stage, d.rating, d.notes, now, d.stage === 'hired' ? now : null,
          req.auth!.userId, now, now
        );
      const id = Number(r.lastInsertRowid);
      await logActivity(db, id, 'created', `Candidate added at stage ${STAGE_LABEL[d.stage]}`, req.auth!.userId);
      res.status(201).json({ candidate: await db.prepare(`SELECT * FROM candidates WHERE id = ?`).get(id) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/candidates/:id', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const d = candidateSchema.omit({ stage: true }).partial().parse(req.body);
      const existing = await db.prepare(`SELECT id FROM candidates WHERE id = ?`).get(id);
      if (!existing) return void res.status(404).json({ error: 'Candidate not found' });
      const map: Record<string, string> = {
        jobOpeningId: 'job_opening_id', fullName: 'full_name', email: 'email', phone: 'phone',
        currentTitle: 'current_title', experienceYears: 'experience_years', expectedSalary: 'expected_salary',
        source: 'source', rating: 'rating', notes: 'notes',
      };
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const [k, col] of Object.entries(map)) {
        if (k in req.body && (d as Record<string, unknown>)[k] !== undefined) {
          sets.push(`${col} = ?`);
          vals.push((d as Record<string, unknown>)[k]);
        }
      }
      sets.push('updated_at = ?');
      vals.push(nowIso(), id);
      await db.prepare(`UPDATE candidates SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      res.json({ candidate: await db.prepare(`SELECT * FROM candidates WHERE id = ?`).get(id) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/candidates/:id/stage', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const { stage, reason } = stageSchema.parse(req.body);
      const c = (await db.prepare(`SELECT id, stage FROM candidates WHERE id = ?`).get(id)) as
        | { id: number; stage: string }
        | undefined;
      if (!c) return void res.status(404).json({ error: 'Candidate not found' });
      if (c.stage === stage) return void res.json({ candidate: c });
      const now = nowIso();
      await db
        .prepare(
          `UPDATE candidates SET stage = ?, stage_changed_at = ?, updated_at = ?,
             hired_at = CASE WHEN ?::text = 'hired' THEN ?::text ELSE hired_at END,
             rejection_reason = CASE WHEN ?::text = 'rejected' THEN ?::text ELSE rejection_reason END
           WHERE id = ?`
        )
        .run(stage, now, now, stage, now, stage, reason, id);
      await logActivity(
        db, id, 'stage_change',
        `Moved from ${STAGE_LABEL[c.stage]} to ${STAGE_LABEL[stage]}${reason ? ` — ${reason}` : ''}`,
        req.auth!.userId
      );
      res.json({ candidate: await db.prepare(`SELECT * FROM candidates WHERE id = ?`).get(id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/candidates/:id/notes', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const { content } = z.object({ content: z.string().trim().min(1).max(5000) }).parse(req.body);
      const exists = await db.prepare(`SELECT id FROM candidates WHERE id = ?`).get(id);
      if (!exists) return void res.status(404).json({ error: 'Candidate not found' });
      await logActivity(db, id, 'note', content, req.auth!.userId);
      res.status(201).json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/candidates/:id', requireStrictAdmin, async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return void res.status(400).json({ error: 'Invalid id' });
    const r = await db.prepare(`DELETE FROM candidates WHERE id = ?`).run(id);
    if (!r.changes) return void res.status(404).json({ error: 'Candidate not found' });
    await recordAudit(db, {
      actorUserId: req.auth!.userId, action: 'CANDIDATE_DELETED', entityType: 'candidate', entityId: id,
      details: 'Deleted candidate record', ipAddress: req.ip || '',
    });
    res.json({ success: true });
  });

  // Convert a candidate into an employee (creates employee + optional login account)
  router.post('/candidates/:id/convert', requireStrictAdmin, async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const d = convertSchema.parse(req.body);
      const c = (await db.prepare(`SELECT * FROM candidates WHERE id = ?`).get(id)) as
        | { id: number; full_name: string; email: string; phone: string; employee_id: number | null; stage: string; job_opening_id: number | null }
        | undefined;
      if (!c) return void res.status(404).json({ error: 'Candidate not found' });
      if (c.employee_id) return void res.status(409).json({ error: 'This candidate is already an employee' });
      const email = d.email || c.email;
      if (!email) return void res.status(400).json({ error: 'An email address is required to create the employee' });
      if (d.createAccount && (!d.username || !d.password)) {
        return void res.status(400).json({ error: 'Username and initial password are required when creating an account' });
      }

      const employeeInput = createEmployeeSchema.parse({
        ...d,
        fullName: c.full_name,
        email,
        phone: c.phone,
        adminNotes: `Hired via recruitment (candidate #${c.id})`,
      });
      const employeeId = await createEmployeeRecord(db, employeeInput, req.auth!.userId, req.ip || '');

      const now = nowIso();
      await withTransaction(db, async (tx) => {
        await tx
          .prepare(
            `UPDATE candidates SET employee_id = ?, stage = 'hired', stage_changed_at = ?,
               hired_at = COALESCE(hired_at, ?), updated_at = ? WHERE id = ?`
          )
          .run(employeeId, now, now, now, id);
        await logActivity(tx, id, 'converted', `Converted to employee record #${employeeId}`, req.auth!.userId);
        if (c.job_opening_id) {
          // Mark the job filled once every opening has a hire.
          await tx
            .prepare(
              `UPDATE job_openings SET status = 'filled', updated_at = ?
               WHERE id = ? AND status IN ('open', 'on_hold')
                 AND openings_count <= (SELECT COUNT(*) FROM candidates WHERE job_opening_id = ? AND stage = 'hired')`
            )
            .run(now, c.job_opening_id, c.job_opening_id);
        }
      });
      res.status(201).json({ employeeId });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Interviews ----------
  router.get('/interviews', async (req, res) => {
    const upcomingOnly = req.query.upcoming !== 'false';
    const interviews = await db.query(
      `SELECT i.*, c.full_name AS candidate_name, c.stage AS candidate_stage, j.title AS job_title,
              e.full_name AS interviewer_name
       FROM candidate_interviews i
       JOIN candidates c ON c.id = i.candidate_id
       LEFT JOIN job_openings j ON j.id = c.job_opening_id
       LEFT JOIN employees e ON e.id = i.interviewer_employee_id
       ${upcomingOnly ? `WHERE i.status = 'scheduled' AND i.scheduled_at >= ?` : ''}
       ORDER BY i.scheduled_at ${upcomingOnly ? 'ASC' : 'DESC'} LIMIT 500`,
      upcomingOnly ? [nowIso()] : []
    );
    res.json({ interviews });
  });

  router.post('/candidates/:id/interviews', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const d = interviewSchema.parse(req.body);
      const when = new Date(d.scheduledAt);
      if (Number.isNaN(when.getTime())) return void res.status(400).json({ error: 'Invalid interview date/time' });
      const c = (await db.prepare(`SELECT id, stage FROM candidates WHERE id = ?`).get(id)) as
        | { id: number; stage: string }
        | undefined;
      if (!c) return void res.status(404).json({ error: 'Candidate not found' });
      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO candidate_interviews (candidate_id, scheduled_at, duration_minutes, interviewer_employee_id, mode,
             location, status, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`
        )
        .run(id, when.toISOString(), d.durationMinutes, d.interviewerEmployeeId ?? null, d.mode, d.location,
          req.auth!.userId, now, now);
      await logActivity(db, id, 'interview', `Interview scheduled for ${when.toISOString()} (${d.mode.replace('_', ' ')})`, req.auth!.userId);
      // Scheduling an interview moves early-stage candidates forward automatically.
      if (c.stage === 'new' || c.stage === 'screening') {
        await db
          .prepare(`UPDATE candidates SET stage = 'interview', stage_changed_at = ?, updated_at = ? WHERE id = ?`)
          .run(now, now, id);
        await logActivity(db, id, 'stage_change', `Moved from ${STAGE_LABEL[c.stage]} to Interview`, req.auth!.userId);
      }
      res.status(201).json({ interviewId: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/interviews/:id', async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return void res.status(400).json({ error: 'Invalid id' });
      const d = interviewUpdateSchema.parse(req.body);
      const iv = (await db.prepare(`SELECT * FROM candidate_interviews WHERE id = ?`).get(id)) as
        | { id: number; candidate_id: number }
        | undefined;
      if (!iv) return void res.status(404).json({ error: 'Interview not found' });
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (d.status) { sets.push('status = ?'); vals.push(d.status); }
      if (d.feedback !== undefined) { sets.push('feedback = ?'); vals.push(d.feedback); }
      if (d.rating !== undefined) { sets.push('rating = ?'); vals.push(d.rating); }
      if (d.scheduledAt) {
        const when = new Date(d.scheduledAt);
        if (Number.isNaN(when.getTime())) return void res.status(400).json({ error: 'Invalid interview date/time' });
        sets.push('scheduled_at = ?');
        vals.push(when.toISOString());
      }
      sets.push('updated_at = ?');
      vals.push(nowIso(), id);
      await db.prepare(`UPDATE candidate_interviews SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      if (d.status && d.status !== 'scheduled') {
        await logActivity(db, iv.candidate_id, 'interview',
          `Interview marked ${d.status.replace('_', ' ')}${d.feedback ? ` — ${d.feedback}` : ''}`, req.auth!.userId);
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
