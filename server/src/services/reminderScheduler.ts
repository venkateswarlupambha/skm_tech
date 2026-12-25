import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { isValidTimezone, nowIso } from '../config/timezone.js';
import { runWithRlsBypass, runWithTenant } from '../db/tenantContext.js';
import { getAllSettings } from './settingsService.js';
import { normaliseLeadDays, runReminders } from './reminderService.js';

/**
 * Automatic daily reminders (Phase 10).
 *
 * An in-process scheduler ticks every minute and, once a day at the
 * configured time (default 07:00 Europe/London; REMINDER_TIME /
 * REMINDER_TIMEZONE, or REMINDER_HOUR_UTC to pin a UTC hour), sends each
 * active company's due reminders. On startup it catches up immediately if
 * the last daily run was more than 24h ago (or never happened), so a
 * server that was down over the scheduled time does not skip a day.
 *
 * Duplicate-run safety, in layers:
 *  1. A Postgres advisory lock: only one server instance runs a tick at a
 *     time (safe to run multiple instances; the others skip).
 *  2. A per-company claim row in reminder_runs: UNIQUE(company, date)
 *     WHERE kind='daily', claimed before sending.
 *  3. reminder_log window dedup inside runReminders itself.
 *
 * RLS: company ids are listed under an explicit bypass (ids + status
 * only); every company's settings/reminders then run under that company's
 * tenant context, exactly like a signed-in admin of that company.
 */

export interface ReminderSchedule {
  hour: number;
  minute: number;
  timeZone: string;
}

export function scheduleFromConfig(config: AppConfig): ReminderSchedule {
  if (config.reminderHourUtc != null && Number.isFinite(config.reminderHourUtc)) {
    const hour = Math.min(23, Math.max(0, Math.floor(config.reminderHourUtc)));
    return { hour, minute: 0, timeZone: 'UTC' };
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(config.reminderTime || '07:00').trim());
  const hour = match ? Math.min(23, Math.max(0, Number(match[1]))) : 7;
  const minute = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  const timeZone = config.reminderTimezone && isValidTimezone(config.reminderTimezone)
    ? config.reminderTimezone
    : 'Europe/London';
  return { hour, minute, timeZone };
}

export function scheduleLabel(schedule: ReminderSchedule): string {
  const hh = String(schedule.hour).padStart(2, '0');
  const mm = String(schedule.minute).padStart(2, '0');
  return `${hh}:${mm} ${schedule.timeZone}`;
}

/** Calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function dateInTimezone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function addDaysToDateStr(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + days * 86400000)
    .toISOString().slice(0, 10);
}

/** UTC instant of a wall-clock time on a given date in a timezone. */
export function zonedTimeToUtc(dateStr: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  // Start from the wall time read as UTC, then correct by the zone offset
  // at that instant (one refinement pass handles DST boundaries).
  let utc = Date.UTC(y, m - 1, d, hour, minute);
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(new Date(utc));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    const wanted = Date.UTC(y, m - 1, d, hour, minute);
    const diff = wanted - asUtc;
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

/** Next scheduled daily run strictly after `now`. */
export function nextScheduledRun(now: Date, schedule: ReminderSchedule): Date {
  const today = dateInTimezone(now, schedule.timeZone);
  const todayAt = zonedTimeToUtc(today, schedule.hour, schedule.minute, schedule.timeZone);
  if (todayAt.getTime() > now.getTime()) return todayAt;
  return zonedTimeToUtc(addDaysToDateStr(today, 1), schedule.hour, schedule.minute, schedule.timeZone);
}

export type DailyRunDecision = 'scheduled' | 'catchup' | null;

/**
 * Should today's daily run happen at `now`, given when the last daily run
 * finished? Due when the scheduled time has passed today and no daily run
 * has happened today; catch-up when the last run is over 24h old (or
 * never) even if today's scheduled time is still ahead (server was down).
 */
export function dailyRunDecision(
  now: Date,
  lastDailyRunAt: Date | null,
  schedule: ReminderSchedule
): DailyRunDecision {
  const today = dateInTimezone(now, schedule.timeZone);
  if (lastDailyRunAt && dateInTimezone(lastDailyRunAt, schedule.timeZone) === today) return null;
  const todayAt = zonedTimeToUtc(today, schedule.hour, schedule.minute, schedule.timeZone);
  if (now.getTime() >= todayAt.getTime()) return 'scheduled';
  if (!lastDailyRunAt || now.getTime() - lastDailyRunAt.getTime() > 24 * 3600000) return 'catchup';
  return null;
}

export interface ReminderRunRow {
  id: number;
  company_id: number;
  run_date: string;
  kind: string;
  trigger_source: string;
  status: string;
  due_count: number;
  sent_count: number;
  emailed_count: number;
  details: string;
  started_at: string;
  finished_at: string | null;
}

export async function getLastReminderRun(db: DB, companyId: number): Promise<ReminderRunRow | null> {
  const row = await db.prepare(
    `SELECT * FROM reminder_runs WHERE company_id = ? ORDER BY started_at DESC, id DESC LIMIT 1`
  ).get(companyId) as ReminderRunRow | undefined;
  return row ?? null;
}

async function getLastDailyRun(db: DB, companyId: number): Promise<ReminderRunRow | null> {
  const row = await db.prepare(
    `SELECT * FROM reminder_runs WHERE company_id = ? AND kind = 'daily' AND status = 'completed'
     ORDER BY started_at DESC, id DESC LIMIT 1`
  ).get(companyId) as ReminderRunRow | undefined;
  return row ?? null;
}

/** Status for the Approvals Centre card (call under the company's tenant context). */
export async function getReminderStatus(db: DB, config: AppConfig, companyId: number, now = new Date()) {
  const settings = await getAllSettings(db, companyId);
  const schedule = scheduleFromConfig(config);
  const lastRun = await getLastReminderRun(db, companyId);
  return {
    schedulerEnabled: config.remindersEnabled !== false,
    companyEnabled: settings.daily_reminders_enabled !== false,
    leadDays: normaliseLeadDays(settings.reminder_lead_days),
    schedule: scheduleLabel(schedule),
    nextRunAt: config.remindersEnabled === false || settings.daily_reminders_enabled === false
      ? null
      : nextScheduledRun(now, schedule).toISOString(),
    lastRun: lastRun
      ? {
          kind: lastRun.kind,
          triggerSource: lastRun.trigger_source,
          status: lastRun.status,
          due: Number(lastRun.due_count),
          sent: Number(lastRun.sent_count),
          emailed: Number(lastRun.emailed_count),
          startedAt: lastRun.started_at,
          finishedAt: lastRun.finished_at,
        }
      : null,
  };
}

/**
 * Claim today's daily run for a company. Returns the run row id, or null
 * when another instance/tick already claimed (or completed) today. A
 * previously failed claim can be retried.
 */
async function claimDailyRun(
  db: DB, companyId: number, runDate: string, trigger: 'scheduled' | 'catchup', now: Date
): Promise<number | null> {
  const inserted = await db.prepare(
    `INSERT INTO reminder_runs (company_id, run_date, kind, trigger_source, status, started_at)
     VALUES (?, ?, 'daily', ?, 'running', ?)
     ON CONFLICT (company_id, run_date) WHERE kind = 'daily' DO NOTHING
     RETURNING id`
  ).get(companyId, runDate, trigger, now.toISOString()) as { id: number } | undefined;
  if (inserted) return Number(inserted.id);
  const existing = await db.prepare(
    `SELECT id, status FROM reminder_runs WHERE company_id = ? AND run_date = ? AND kind = 'daily'`
  ).get(companyId, runDate) as { id: number; status: string } | undefined;
  if (existing && existing.status === 'failed') {
    const retried = await db.prepare(
      `UPDATE reminder_runs SET status = 'running', trigger_source = ?, started_at = ?, finished_at = NULL, details = ''
       WHERE id = ? AND status = 'failed' RETURNING id`
    ).get(trigger, now.toISOString(), existing.id) as { id: number } | undefined;
    return retried ? Number(retried.id) : null;
  }
  return null;
}

async function finishRun(
  db: DB, runId: number, status: 'completed' | 'failed',
  counts: { due: number; sent: number; emailed: number }, details: string,
  finishedAt: Date = new Date()
): Promise<void> {
  await db.prepare(
    `UPDATE reminder_runs SET status = ?, due_count = ?, sent_count = ?, emailed_count = ?,
       details = ?, finished_at = ? WHERE id = ?`
  ).run(status, counts.due, counts.sent, counts.emailed, details, finishedAt.toISOString(), runId);
}

/** Manual "Run now" from the Approvals Centre, recorded for the status card. */
export async function runRemindersNow(
  db: DB, config: AppConfig, actorUserId: number, companyId: number
) {
  const schedule = scheduleFromConfig(config);
  const settings = await getAllSettings(db, companyId);
  const leadDays = normaliseLeadDays(settings.reminder_lead_days);
  const today = dateInTimezone(new Date(), schedule.timeZone);
  const run = await db.prepare(
    `INSERT INTO reminder_runs (company_id, run_date, kind, trigger_source, status, started_at)
     VALUES (?, ?, 'manual', 'manual', 'running', ?) RETURNING id`
  ).get(companyId, today, nowIso()) as { id: number };
  try {
    const result = await runReminders(db, config, actorUserId, companyId, { today, leadDays, source: 'manual' });
    await finishRun(db, Number(run.id), 'completed',
      { due: result.due, sent: result.sent, emailed: result.emailed }, 'Manual run from Approvals Centre');
    return result;
  } catch (err) {
    await finishRun(db, Number(run.id), 'failed', { due: 0, sent: 0, emailed: 0 },
      err instanceof Error ? err.message : 'Manual reminder run failed');
    throw err;
  }
}

export interface TickCompanyResult {
  companyId: number;
  outcome: 'sent' | 'not-due' | 'disabled' | 'already-claimed' | 'failed';
  trigger?: 'scheduled' | 'catchup';
  due?: number;
  sent?: number;
  emailed?: number;
  error?: string;
}

const ADVISORY_LOCK_KEY = 727_272_010;

/**
 * One scheduler tick: for every active company, run today's reminders if
 * due. Exported for tests (inject `now`); the interval wrapper below is
 * what index.ts starts. Safe across instances via the advisory lock.
 */
export async function runDailyRemindersTick(
  db: DB, config: AppConfig, now = new Date()
): Promise<{ skipped?: string; companies: TickCompanyResult[] }> {
  if (config.remindersEnabled === false) return { skipped: 'disabled', companies: [] };
  const schedule = scheduleFromConfig(config);
  const today = dateInTimezone(now, schedule.timeZone);

  const lockClient = await db.pool.connect();
  try {
    const lock = await lockClient.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked', [ADVISORY_LOCK_KEY]
    );
    if (!lock.rows[0]?.locked) return { skipped: 'locked', companies: [] };
    try {
      const companies = await runWithRlsBypass(
        'daily reminder scheduler: list active company ids only',
        () => db.prepare(`SELECT id FROM companies WHERE status = 'active' ORDER BY id ASC`).all()
      ) as Array<{ id: number }>;

      const results: TickCompanyResult[] = [];
      for (const { id: companyId } of companies) {
        try {
          const result = await runWithTenant(companyId, async (): Promise<TickCompanyResult> => {
            const settings = await getAllSettings(db, companyId);
            if (settings.daily_reminders_enabled === false) {
              return { companyId, outcome: 'disabled' };
            }
            const lastDaily = await getLastDailyRun(db, companyId);
            const lastAt = lastDaily?.finished_at ? new Date(lastDaily.finished_at) : null;
            const decision = dailyRunDecision(now, lastAt, schedule);
            if (!decision) return { companyId, outcome: 'not-due' };
            const runId = await claimDailyRun(db, companyId, today, decision, now);
            if (runId == null) return { companyId, outcome: 'already-claimed', trigger: decision };
            try {
              const leadDays = normaliseLeadDays(settings.reminder_lead_days);
              const sent = await runReminders(db, config, null, companyId, {
                today, leadDays, source: decision,
              });
              await finishRun(db, runId, 'completed',
                { due: sent.due, sent: sent.sent, emailed: sent.emailed },
                decision === 'catchup' ? 'Catch-up run (last run over 24h ago)' : 'Scheduled daily run',
                now);
              return {
                companyId, outcome: 'sent', trigger: decision,
                due: sent.due, sent: sent.sent, emailed: sent.emailed,
              };
            } catch (err) {
              await finishRun(db, runId, 'failed', { due: 0, sent: 0, emailed: 0 },
                err instanceof Error ? err.message : 'Daily reminder run failed', now);
              throw err;
            }
          });
          results.push(result);
        } catch (err) {
          results.push({
            companyId, outcome: 'failed',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      return { companies: results };
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    lockClient.release();
  }
}

/**
 * Start the in-process scheduler: an immediate tick (startup catch-up),
 * then one tick a minute. Returns a stop function. No-op when
 * REMINDERS_ENABLED=false.
 */
export function startReminderScheduler(db: DB, config: AppConfig): () => void {
  if (config.remindersEnabled === false) {
    console.log('Daily reminders scheduler disabled (REMINDERS_ENABLED=false); manual runs still available.');
    return () => undefined;
  }
  const schedule = scheduleFromConfig(config);
  console.log(`Daily reminders scheduler on: ${scheduleLabel(schedule)} (catch-up if last run >24h ago).`);
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const { companies } = await runDailyRemindersTick(db, config);
      for (const c of companies) {
        if (c.outcome === 'sent') {
          console.log(`[reminders] company ${c.companyId}: ${c.trigger} run sent ${c.sent}/${c.due} (${c.emailed} emailed)`);
        } else if (c.outcome === 'failed') {
          console.error(`[reminders] company ${c.companyId} failed: ${c.error}`);
        }
      }
    } catch (err) {
      console.error('[reminders] scheduler tick failed:', err);
    } finally {
      ticking = false;
    }
  };
  const startup = setTimeout(() => { void tick(); }, 5_000);
  startup.unref?.();
  const interval = setInterval(() => { void tick(); }, 60_000);
  interval.unref?.();
  return () => {
    clearTimeout(startup);
    clearInterval(interval);
  };
}
