import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { sendEmail, OutgoingEmail } from './mailService.js';
import { getAllSettings } from './settingsService.js';
import { notifyAdmins, notifyUser } from './notificationService.js';
import { recordAudit } from './auditService.js';

export interface DueReminder {
  companyId: number;
  reminderType: 'visa_expiry' | 'passport_expiry' | 'probation_end' | 'document_expiry';
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  employeeEmail: string;
  userId: number | null;
  dueDate: string;
  daysUntil: number;
  windowDays: number;
  label: string;
  alreadySent: boolean;
}

function ukDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}

function windowFor(daysUntil: number): number | null {
  if (daysUntil < 0) return 0; // overdue — remind once per due date
  if (daysUntil <= 7) return 7;
  if (daysUntil <= 30) return 30;
  if (daysUntil <= 90) return 90;
  return null;
}

/**
 * Scan for UK compliance reminders that are due: visa / passport expiry
 * (right-to-work re-checks), probation end dates, and document expiries.
 * Pure read — safe to call for a preview. Windows: 90 / 30 / 7 days and
 * overdue, each sent at most once per employee + due date (reminder_log).
 */
export async function findDueReminders(db: DB, today = new Date().toISOString().slice(0, 10), companyId?: number | null): Promise<DueReminder[]> {
  const horizon = new Date(new Date(`${today}T00:00:00Z`).getTime() + 90 * 86400000).toISOString().slice(0, 10);
  const companyFilter = companyId != null ? 'AND company_id = ?' : '';
  const companyParams = companyId != null ? [companyId] : [];
  const employees = await db.prepare(
    `SELECT id, company_id, full_name, employee_code, email, user_id, visa_type, visa_expiry_date,
            passport_expiry_date, probation_end_date
     FROM employees
     WHERE employment_status = 'active' ${companyFilter}
       AND ((visa_expiry_date IS NOT NULL AND visa_expiry_date <= ?)
         OR (passport_expiry_date IS NOT NULL AND passport_expiry_date <= ?)
         OR (probation_end_date IS NOT NULL AND probation_end_date <= ?))`
  ).all(...companyParams, horizon, horizon, horizon) as Array<Record<string, unknown>>;

  const docs = await db.prepare(
    `SELECT d.id, d.company_id, d.title, d.expiry_date, e.id AS employee_id, e.full_name, e.employee_code, e.email, e.user_id
     FROM documents d JOIN employees e ON e.id = d.owner_employee_id AND e.company_id = d.company_id
     WHERE e.employment_status = 'active' AND d.expiry_date IS NOT NULL AND d.expiry_date <= ?
       AND d.verification_status != 'expired' ${companyId != null ? 'AND d.company_id = ?' : ''}`
  ).all(horizon, ...companyParams) as Array<Record<string, unknown>>;

  const sentRows = await db.prepare(`SELECT reminder_type, employee_id, due_date, window_days FROM reminder_log ${companyId != null ? 'WHERE company_id = ?' : ''}`).all(...companyParams) as
    Array<{ reminder_type: string; employee_id: number; due_date: string; window_days: number }>;
  const sentKeys = new Set(sentRows.map((r) => `${r.reminder_type}|${r.employee_id}|${r.due_date}|${r.window_days}`));

  const out: DueReminder[] = [];
  const push = (
    reminderType: DueReminder['reminderType'], emp: Record<string, unknown>, dueDate: string, label: string
  ) => {
    const daysUntil = Math.round((new Date(`${dueDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
    const windowDays = windowFor(daysUntil);
    if (windowDays === null) return;
    const employeeId = Number(emp.id ?? emp.employee_id);
    out.push({
      companyId: Number(emp.company_id),
      reminderType,
      employeeId,
      employeeName: String(emp.full_name),
      employeeCode: String(emp.employee_code),
      employeeEmail: String(emp.email || ''),
      userId: emp.user_id != null ? Number(emp.user_id) : null,
      dueDate,
      daysUntil,
      windowDays,
      label,
      alreadySent: sentKeys.has(`${reminderType}|${employeeId}|${dueDate}|${windowDays}`),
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
 * in-app notification to the employee and to admins, and a reminder_log
 * row so the same window is never sent twice.
 */
export async function runReminders(db: DB, config: AppConfig, actorUserId: number, companyId?: number | null) {
  const due = await findDueReminders(db, undefined, companyId);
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
    if (r.employeeEmail) {
      const email = buildReminderEmail(await companyNameFor(r.companyId), r);
      const result = await sendEmail(config, email);
      if (result.sent) { emailed++; status = 'emailed'; }
      else if (result.prepared) { prepared.push(result.prepared); status = 'prepared'; }
    }
    if (r.userId) {
      await notifyUser(db, {
        userId: r.userId, category: 'reminder',
        title: r.reminderType === 'probation_end' ? 'Probation review coming up' : 'Document / right-to-work expiry reminder',
        message: r.label, linkUrl: '/employee/documents',
      });
    }
    await notifyAdmins(db, {
      category: 'reminder',
      title: `Reminder: ${r.employeeName} (${r.employeeCode})`,
      message: r.label, linkUrl: `/admin/employees/${r.employeeId}`,
    }, r.companyId);
    await db.prepare(
      `INSERT INTO reminder_log (company_id, reminder_type, employee_id, due_date, window_days, channel, status, details, created_at)
       VALUES (?, ?, ?, ?, ?, 'email', ?, ?, ?) ON CONFLICT (reminder_type, employee_id, due_date, window_days) DO NOTHING`
    ).run(r.companyId, r.reminderType, r.employeeId, r.dueDate, r.windowDays, status, r.label, nowIso());
  }

  await recordAudit(db, {
    companyId: companyId ?? undefined,
    actorUserId, action: 'REMINDERS_RUN', entityType: 'system',
    details: `Reminder run: ${toSend.length} sent/prepared (${emailed} emailed, ${prepared.length} prepared for manual sending), ${due.length - toSend.length} already sent for their window`,
  });
  return { due: due.length, sent: toSend.length, emailed, prepared, skippedAlreadySent: due.length - toSend.length, items: toSend };
}
