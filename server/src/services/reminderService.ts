import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { sendEmail, OutgoingEmail } from './mailService.js';
import { getAllSettings } from './settingsService.js';
import { notifyAdmins, notifyUser } from './notificationService.js';
import { recordAudit } from './auditService.js';

export interface DueReminder {
  companyId: number;
  reminderType: 'visa_expiry' | 'passport_expiry' | 'probation_end' | 'document_expiry' | 'interview';
  employeeId: number | null;
  candidateId?: number | null;
  employeeName: string;
  employeeCode: string;
  employeeEmail: string;
  userId: number | null;
  /** Line manager's user id (notified for their team member's expiry). */
  managerUserId?: number | null;
  dueDate: string;
  daysUntil: number;
  windowDays: number;
  label: string;
  alreadySent: boolean;
}

/** Lead-day choices a company can pick in Settings (default 90). */
export const REMINDER_LEAD_DAY_OPTIONS = [7, 30, 60, 90] as const;

export function normaliseLeadDays(value: unknown): number {
  const n = Number(value);
  return (REMINDER_LEAD_DAY_OPTIONS as readonly number[]).includes(n) ? n : 90;
}

function ukDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}

function windowFor(daysUntil: number, leadDays = 90): number | null {
  if (daysUntil < 0) return 0; // overdue — remind once per due date
  if (daysUntil > leadDays) return null; // outside this company's lead time
  if (daysUntil <= 7) return 7;
  if (daysUntil <= 30) return 30;
  return 90;
}

/**
 * Scan for UK compliance reminders that are due: visa / passport expiry
 * (right-to-work re-checks), probation end dates, document expiries, and
 * candidate interviews in the next 48 hours. Pure read — safe to call for
 * a preview. Windows: 90 / 30 / 7 days and overdue (capped by the
 * company's lead days), each sent at most once per subject + due date
 * (reminder_log). Interviews remind once, 2 days ahead.
 */
export async function findDueReminders(
  db: DB,
  today = new Date().toISOString().slice(0, 10),
  companyId?: number | null,
  leadDays = 90
): Promise<DueReminder[]> {
  const lead = normaliseLeadDays(leadDays);
  const horizon = new Date(new Date(`${today}T00:00:00Z`).getTime() + lead * 86400000).toISOString().slice(0, 10);
  const companyFilter = companyId != null ? 'AND e.company_id = ?' : '';
  const companyParams = companyId != null ? [companyId] : [];
  const employees = await db.prepare(
    `SELECT e.id, e.company_id, e.full_name, e.employee_code, e.email, e.user_id, e.visa_type,
            e.visa_expiry_date, e.passport_expiry_date, e.probation_end_date,
            m.user_id AS manager_user_id
     FROM employees e
     LEFT JOIN employees m ON m.id = e.manager_employee_id AND m.company_id = e.company_id
     WHERE e.employment_status = 'active' ${companyFilter}
       AND ((e.visa_expiry_date IS NOT NULL AND e.visa_expiry_date <= ?)
         OR (e.passport_expiry_date IS NOT NULL AND e.passport_expiry_date <= ?)
         OR (e.probation_end_date IS NOT NULL AND e.probation_end_date <= ?))`
  ).all(...companyParams, horizon, horizon, horizon) as Array<Record<string, unknown>>;

  const docs = await db.prepare(
    `SELECT d.id, d.company_id, d.title, d.expiry_date, e.id AS employee_id, e.full_name,
            e.employee_code, e.email, e.user_id, m.user_id AS manager_user_id
     FROM documents d
     JOIN employees e ON e.id = d.owner_employee_id AND e.company_id = d.company_id
     LEFT JOIN employees m ON m.id = e.manager_employee_id AND m.company_id = e.company_id
     WHERE e.employment_status = 'active' AND d.expiry_date IS NOT NULL AND d.expiry_date <= ?
       AND d.verification_status != 'expired' ${companyId != null ? 'AND d.company_id = ?' : ''}`
  ).all(horizon, ...companyParams) as Array<Record<string, unknown>>;

  // Interviews in the next 48 hours (from start of today, UTC dates).
  const interviewFrom = `${today}T00:00:00.000Z`;
  const interviewTo = new Date(new Date(interviewFrom).getTime() + 2 * 86400000).toISOString();
  const interviews = await db.prepare(
    `SELECT i.id, i.company_id, i.candidate_id, i.title, i.interview_type, i.scheduled_at,
            i.interviewers, i.created_by_user_id, c.full_name AS candidate_name
     FROM candidate_interviews i
     JOIN candidates c ON c.id = i.candidate_id AND c.company_id = i.company_id
     WHERE i.status = 'scheduled' AND i.scheduled_at >= ? AND i.scheduled_at < ?
       ${companyId != null ? 'AND i.company_id = ?' : ''}
     ORDER BY i.scheduled_at ASC`
  ).all(interviewFrom, interviewTo, ...companyParams) as Array<Record<string, unknown>>;

  const sentRows = await db.prepare(
    `SELECT reminder_type, employee_id, candidate_id, due_date, window_days FROM reminder_log ${companyId != null ? 'WHERE company_id = ?' : ''}`
  ).all(...companyParams) as
    Array<{ reminder_type: string; employee_id: number | null; candidate_id: number | null; due_date: string; window_days: number }>;
  const sentKeys = new Set(sentRows.map((r) =>
    `${r.reminder_type}|${r.employee_id ?? 0}|${r.candidate_id ?? 0}|${r.due_date}|${r.window_days}`));

  const out: DueReminder[] = [];
  const push = (
    reminderType: DueReminder['reminderType'], emp: Record<string, unknown>, dueDate: string, label: string
  ) => {
    const daysUntil = Math.round((new Date(`${dueDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
    const windowDays = windowFor(daysUntil, lead);
    if (windowDays === null) return;
    const employeeId = Number(emp.id ?? emp.employee_id);
    out.push({
      companyId: Number(emp.company_id),
      reminderType,
      employeeId,
      candidateId: null,
      employeeName: String(emp.full_name),
      employeeCode: String(emp.employee_code),
      employeeEmail: String(emp.email || ''),
      userId: emp.user_id != null ? Number(emp.user_id) : null,
      managerUserId: emp.manager_user_id != null ? Number(emp.manager_user_id) : null,
      dueDate,
      daysUntil,
      windowDays,
      label,
      alreadySent: sentKeys.has(`${reminderType}|${employeeId}|0|${dueDate}|${windowDays}`),
    });
  };

  for (const e of employees) {
    if (e.visa_expiry_date) push('visa_expiry', e, String(e.visa_expiry_date), `Visa (${e.visa_type || 'type not recorded'}) expires ${ukDate(String(e.visa_expiry_date))} — right-to-work re-check needed`);
    if (e.passport_expiry_date) push('passport_expiry', e, String(e.passport_expiry_date), `Passport expires ${ukDate(String(e.passport_expiry_date))}`);
    if (e.probation_end_date) push('probation_end', e, String(e.probation_end_date), `Probation ends ${ukDate(String(e.probation_end_date))} — review meeting due`);
  }
  for (const d of docs) {
    push('document_expiry', d, String(d.expiry_date), `Document "${d.title}" expires ${ukDate(String(d.expiry_date))}`);
  }
  for (const i of interviews) {
    const dueDate = String(i.scheduled_at).slice(0, 10);
    const daysUntil = Math.round((new Date(`${dueDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
    const candidateId = Number(i.candidate_id);
    const when = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London',
    }).format(new Date(String(i.scheduled_at)));
    out.push({
      companyId: Number(i.company_id),
      reminderType: 'interview',
      employeeId: null,
      candidateId,
      employeeName: String(i.candidate_name),
      employeeCode: '',
      employeeEmail: '',
      userId: i.created_by_user_id != null ? Number(i.created_by_user_id) : null,
      managerUserId: null,
      dueDate,
      daysUntil,
      windowDays: 2,
      label: `Interview with ${i.candidate_name} (${String(i.interview_type).replace(/_/g, ' ')}) on ${when}${i.interviewers ? ` — interviewers: ${i.interviewers}` : ''}`,
      alreadySent: sentKeys.has(`interview|0|${candidateId}|${dueDate}|2`),
    });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil || a.employeeName.localeCompare(b.employeeName));
}

export function buildReminderEmail(companyName: string, r: DueReminder): OutgoingEmail {
  const when = r.daysUntil < 0 ? `was due on ${ukDate(r.dueDate)} (${Math.abs(r.daysUntil)} day(s) ago)`
    : r.daysUntil === 0 ? `is due today (${ukDate(r.dueDate)})`
    : `is due on ${ukDate(r.dueDate)} (in ${r.daysUntil} day(s))`;
  const subject = r.reminderType === 'probation_end'
    ? `Probation review reminder — ${r.employeeName}`
    : `Right-to-work / document expiry reminder — ${r.employeeName}`;
  return {
    to: r.employeeEmail,
    subject,
    text: [
      `Hello ${r.employeeName},`,
      '',
      `A quick reminder from ${companyName}: ${r.label.charAt(0).toLowerCase()}${r.label.slice(1)}, which ${when}.`,
      '',
      r.reminderType === 'probation_end'
        ? 'Your manager/HR will arrange your probation review. Please speak to them if you have any questions.'
        : 'Please contact HR as soon as possible so your right-to-work evidence can be checked and updated. If you have already provided updated documents, please ignore this message.',
      '',
      `Thank you,\n${companyName} HR`,
    ].join('\n'),
  };
}

/**
 * Send all due, not-yet-sent reminders: email to the employee (SMTP when
 * configured, otherwise returned as prepared emails for the admin), an
 * in-app notification to the employee, their line manager and admins
 * (interviews: admins + whoever scheduled it), and a reminder_log row so
 * the same window is never sent twice. actorUserId is null for the
 * automatic daily scheduler (audit actor "System").
 */
export async function runReminders(
  db: DB,
  config: AppConfig,
  actorUserId: number | null,
  companyId?: number | null,
  opts: { today?: string; leadDays?: number; source?: 'manual' | 'scheduled' | 'catchup' } = {}
) {
  const due = await findDueReminders(db, opts.today, companyId, opts.leadDays ?? 90);
  const companyNames = new Map<number, string>();
  const companyNameFor = async (cid: number) => {
    if (!companyNames.has(cid)) {
      const settings = await getAllSettings(db, cid);
      companyNames.set(cid, String(settings.company_name || 'Your company'));
    }
    return companyNames.get(cid)!;
  };
  const toSend = due.filter((r) => !r.alreadySent);
  const prepared: OutgoingEmail[] = [];
  let emailed = 0;

  for (const r of toSend) {
    let status = 'notified';
    if (r.reminderType !== 'interview' && r.employeeEmail) {
      const email = buildReminderEmail(await companyNameFor(r.companyId), r);
      const result = await sendEmail(config, email);
      if (result.sent) { emailed++; status = 'emailed'; }
      else if (result.prepared) { prepared.push(result.prepared); status = 'prepared'; }
    }
    if (r.reminderType === 'interview') {
      if (r.userId) {
        await notifyUser(db, {
          companyId: r.companyId, userId: r.userId, category: 'reminder',
          title: 'Interview coming up', message: r.label, linkUrl: '/hiring',
        });
      }
      await notifyAdmins(db, {
        category: 'reminder', title: `Interview reminder: ${r.employeeName}`,
        message: r.label, linkUrl: '/hiring',
      }, r.companyId);
    } else {
      if (r.userId) {
        await notifyUser(db, {
          companyId: r.companyId, userId: r.userId, category: 'reminder',
          title: r.reminderType === 'probation_end' ? 'Probation review coming up' : 'Document / right-to-work expiry reminder',
          message: r.label, linkUrl: '/my/documents',
        });
      }
      if (r.managerUserId && r.managerUserId !== r.userId) {
        await notifyUser(db, {
          companyId: r.companyId, userId: r.managerUserId, category: 'reminder',
          title: `Team reminder: ${r.employeeName}`,
          message: r.label, linkUrl: `/people/${r.employeeId}`,
        });
      }
      await notifyAdmins(db, {
        category: 'reminder',
        title: `Reminder: ${r.employeeName} (${r.employeeCode})`,
        message: r.label, linkUrl: `/people/${r.employeeId}`,
      }, r.companyId);
    }
    await db.prepare(
      `INSERT INTO reminder_log (company_id, reminder_type, employee_id, candidate_id, due_date, window_days, channel, status, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (reminder_type, COALESCE(employee_id, 0), COALESCE(candidate_id, 0), due_date, window_days) DO NOTHING`
    ).run(
      r.companyId, r.reminderType, r.employeeId, r.candidateId ?? null, r.dueDate, r.windowDays,
      r.reminderType === 'interview' ? 'notification' : 'email', status, r.label, nowIso()
    );
  }

  await recordAudit(db, {
    companyId: companyId ?? undefined,
    actorUserId, action: 'REMINDERS_RUN', entityType: 'system',
    details: `Reminder run (${opts.source ?? 'manual'}): ${toSend.length} sent/prepared (${emailed} emailed, ${prepared.length} prepared for manual sending), ${due.length - toSend.length} already sent for their window`,
  });
  return { due: due.length, sent: toSend.length, emailed, prepared, skippedAlreadySent: due.length - toSend.length, items: toSend };
}
