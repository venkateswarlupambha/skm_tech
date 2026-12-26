import pg, { Pool, PoolClient, QueryResultRow } from 'pg';
import { SCHEMA_SQL } from './schema.js';
import { getTenantContext, runWithRlsBypass } from './tenantContext.js';

export { runWithTenant, runWithRlsBypass, getTenantContext } from './tenantContext.js';

pg.types.setTypeParser(20, (val: string) => {
  const n = Number(val);
  return Number.isSafeInteger(n) ? n : val;
});
pg.types.setTypeParser(1700, (val: string) => Number(val));

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint | null;
}

export interface PreparedStatement {
  get<T = unknown>(...params: unknown[]): Promise<T | undefined>;
  all<T = unknown>(...params: unknown[]): Promise<T[]>;
  run(...params: unknown[]): Promise<RunResult>;
}

export interface DB {
  prepare(sql: string): PreparedStatement;
  exec(sql: string): Promise<void>;
  query<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
  /** Internal pool for advanced use (migrations/scripts). */
  pool: Pool;
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

function convertPlaceholders(sql: string): string {
  let i = 0;
  let out = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let idx = 0; idx < sql.length; idx++) {
    const ch = sql[idx];
    const next = sql[idx + 1];
    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        idx++;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += "'";
        idx++;
      } else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += '"';
        idx++;
      } else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === '-' && next === '-') {
      out += '--';
      idx++;
      inLineComment = true;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '/*';
      idx++;
      inBlockComment = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      continue;
    }
    if (ch === '?') {
      i++;
      out += `$${i}`;
      continue;
    }
    out += ch;
  }
  return out;
}

const BOOL_COLS = new Set([
  'is_system','is_active','is_required','is_completed','must_change_password','require_during_shift',
  'is_default','is_read','crosses_midnight','is_auto_generated','is_resolved','is_late','is_early_departure','is_overnight',
  'is_internal_note','is_official','is_paid','is_primary','is_archived',
  'is_cancelled','is_approved','is_verified','has_attachment','is_billable','is_locked','create_accounts'
]);

const INT_BOOL_COLS = new Set(['is_available', 'is_corrected', 'is_private', 'is_override']);

function hasReturning(sql: string): boolean {
  return /\breturning\b/i.test(sql);
}

function isInsert(sql: string): boolean {
  return /^\s*insert\b/i.test(sql);
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === "'") {
        if (input[i + 1] === "'") i++;
        else quoted = false;
      }
      continue;
    }
    if (ch === "'") {
      quoted = true;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function countPlaceholders(value: string): number {
  let count = 0;
  let quoted = false;
  for (let i = 0; i < value.length; i++) {
    if (quoted) {
      if (value[i] === "'") {
        if (value[i + 1] === "'") i++;
        else quoted = false;
      }
      continue;
    }
    if (value[i] === "'") quoted = true;
    else if (value[i] === '?') count++;
  }
  return count;
}

function findClosingParen(input: string, openIndex: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = openIndex; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === "'") {
        if (input[i + 1] === "'") i++;
        else quoted = false;
      }
      continue;
    }
    if (ch === "'") quoted = true;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function coerceParams(sql: string, params: unknown[]): unknown[] {
  if (!params.length) return params;
  // Build map of placeholder index -> column name
  const colByIdx: Array<string | null> = [];
  // INSERT (col,...) VALUES (?,...)
  const insertMatch = /insert\s+into\s+\S+\s*\(([^)]*)\)\s*values\b/i.exec(sql);
  if (insertMatch) {
    const cols = splitTopLevel(insertMatch[1]).map((c) => c.trim().replace(/"/g, ''));
    let pos = insertMatch.index + insertMatch[0].length;
    let pIdx = 0;
    while (pos < sql.length) {
      while (/\s/.test(sql[pos] ?? '')) pos++;
      if (sql[pos] !== '(') break;
      const close = findClosingParen(sql, pos);
      if (close === -1) break;
      const values = splitTopLevel(sql.slice(pos + 1, close));
      values.forEach((value, colIdx) => {
        const col = cols[colIdx] ?? null;
        for (let i = 0; i < countPlaceholders(value); i++) colByIdx[pIdx++] = col;
      });
      pos = close + 1;
      while (/\s/.test(sql[pos] ?? '')) pos++;
      if (sql[pos] !== ',') break;
      pos++;
    }
  } else {
    // SET col = ?, WHERE col = ?, col = ?
    let idx = 0;
    const re = /([a-zA-Z_][\w.]*)\s*=\s*\?/g;
    let m;
    const assignments: Array<{pos:number,col:string}> = [];
    while ((m = re.exec(sql))) assignments.push({pos:m.index, col:m[1].replace(/^.*\./,'')});
    // walk sql and map ? in order
    let qIdx = 0;
    for (let i=0;i<sql.length;i++) {
      if (sql[i] === '?') {
        // find nearest preceding col = ?
        const before = sql.slice(0,i);
        const m2 = /([a-zA-Z_][\w.]*)\s*=\s*$/.exec(before);
        colByIdx[qIdx] = m2 ? m2[1].replace(/^.*\./,'') : null;
        qIdx++;
      }
    }
  }
  return params.map((p, i) => {
    const col = colByIdx[i];
    if (col && BOOL_COLS.has(col)) {
      if (p === 1 || p === '1') return true;
      if (p === 0 || p === '0') return false;
    }
    if (col && INT_BOOL_COLS.has(col) && typeof p === 'boolean') {
      return p ? 1 : 0;
    }
    return p;
  });
}

/**
 * RLS context application. Every pooled query runs in a short transaction
 * with SET LOCAL semantics (set_config(..., true)), so the tenant setting is
 * bound to that transaction only and can never leak through the pool to the
 * next request. No context => empty company + bypass off => fail closed.
 * Values are validated integers/booleans, safe to interpolate.
 */
function tenantSettingsSql(): string {
  const ctx = getTenantContext();
  const companyId = ctx?.companyId != null && Number.isInteger(ctx.companyId) ? String(ctx.companyId) : '';
  const bypass = ctx?.bypass ? 'on' : 'off';
  return `SELECT set_config('app.current_company_id', '${companyId}', true), set_config('app.bypass_rls', '${bypass}', true)`;
}

async function runPooled<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(`BEGIN; ${tenantSettingsSql()}`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

type QueryExecutor = (sql: string, params: unknown[]) => Promise<any>;

function prepareWithExecutor(execute: QueryExecutor, sql: string, useSavepoint: boolean): PreparedStatement {
  const converted = convertPlaceholders(sql);
  const isInsertStmt = isInsert(converted);
  const returning = hasReturning(converted);
  const execSql = isInsertStmt && !returning ? `${converted} RETURNING id` : converted;

  let sp = 0;
  const runQuery = async (querySql: string, params: unknown[]) => {
    const coerced = coerceParams(sql, params);
    if (!useSavepoint) {
      try {
        return await execute(querySql, coerced);
      } catch (err: any) {
        if (isInsertStmt && !returning && err?.code === '42703') {
          return await execute(converted, coerced);
        }
        throw err;
      }
    }
    const savepoint = `sp_${++sp}`;
    await execute(`SAVEPOINT ${savepoint}`, []);
    try {
      const res = await execute(querySql, coerced);
      await execute(`RELEASE SAVEPOINT ${savepoint}`, []);
      return res;
    } catch (err: any) {
      await execute(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
      await execute(`RELEASE SAVEPOINT ${savepoint}`, []);
      if (isInsertStmt && !returning && err?.code === '42703') {
        const savepoint2 = `sp_${++sp}`;
        await execute(`SAVEPOINT ${savepoint2}`, []);
        try {
          const res = await execute(converted, coerced);
          await execute(`RELEASE SAVEPOINT ${savepoint2}`, []);
          return res;
        } catch (err2) {
          await execute(`ROLLBACK TO SAVEPOINT ${savepoint2}`, []);
          await execute(`RELEASE SAVEPOINT ${savepoint2}`, []);
          throw err2;
        }
      }
      throw err;
    }
  };

  return {
    async get<T = unknown>(...params: unknown[]): Promise<T | undefined> {
      const res = await runQuery(execSql, params);
      return (res.rows[0] as T) ?? undefined;
    },
    async all<T = unknown>(...params: unknown[]): Promise<T[]> {
      const res = await runQuery(execSql, params);
      return res.rows as T[];
    },
    async run(...params: unknown[]): Promise<RunResult> {
      const res = await runQuery(execSql, params);
      const row = res.rows[0] as Record<string, unknown> | undefined;
      const lastInsertRowid =
        row && 'id' in row ? (row.id as number | bigint) : null;
      return {
        changes: res.rowCount ?? 0,
        lastInsertRowid,
      };
    },
  };
}

export function createDatabase(databaseUrl: string): DB {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // An idle connection can drop when the network blips (Wi-Fi change, laptop
  // sleep, Supabase restart). pg emits that as an 'error' on the pool; with
  // no listener Node treats it as unhandled and the whole server crashes.
  // Log it instead — the pool discards the dead client and opens a fresh
  // one on the next query.
  pool.on('error', (err) => {
    console.error(`[db] idle connection lost (${(err as NodeJS.ErrnoException).code || err.message}); will reconnect on next query`);
  });

  const db: DB = {
    pool,
    prepare(sql: string): PreparedStatement {
      return prepareWithExecutor(
        (querySql, params) => runPooled(pool, (client) => client.query(querySql, params)),
        sql,
        false
      );
    },
    async exec(sql: string): Promise<void> {
      await runPooled(pool, (client) => client.query(sql));
    },
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await runPooled(pool, (client) => client.query<T>(convertPlaceholders(sql), params));
      return res.rows;
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
  return db;
}

async function ensureColumn(db: DB, table: string, column: string, ddl: string): Promise<void> {
  await db.exec(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${ddl}`);
}


const TENANT_TABLES = [
  'users','departments','employees','employment_history','onboarding_checklist_templates',
  'employee_onboarding_items','sessions','login_events','expected_login_rules','shift_types',
  'recurring_shift_rules','shift_assignments','employee_availability','shift_swaps',
  'attendance_records','attendance_breaks','attendance_corrections','timesheet_imports',
  'timesheet_import_errors','leave_types','leave_requests','holidays','tasks','task_assignments',
  'task_comments','document_categories','documents','document_verification_history','payslips',
  'notifications','support_tickets','support_messages','announcements','announcement_reads',
  'audit_logs','account_invites','app_settings','job_openings','candidates','candidate_interviews',
  'candidate_notes','document_acceptances','reminder_log','employee_import_runs',
  'platform_support_tickets','platform_support_messages','error_logs',
  'two_factor_backup_codes','two_factor_challenges','reminder_runs',
];

/** Primary tenant tables where company_id is enforced NOT NULL after backfill.
 *  Child tables (reachable only via a scoped parent) keep it nullable but are
 *  still backfilled and set on insert where the parent company is known. */
const COMPANY_ID_NOT_NULL = [
  'users','departments','employees','onboarding_checklist_templates','sessions','login_events',
  'expected_login_rules','shift_types','recurring_shift_rules','shift_assignments','attendance_records',
  'attendance_corrections','timesheet_imports','leave_types','leave_requests','holidays','tasks',
  'document_categories','documents','payslips','notifications','support_tickets','announcements',
  'audit_logs','account_invites','app_settings','job_openings','candidates','employee_import_runs',
  'platform_support_tickets','platform_support_messages',
  'two_factor_backup_codes','two_factor_challenges','reminder_runs',
];

/** Global single-column UNIQUEs that must become per-company composites. */
const PER_COMPANY_UNIQUES: Array<[string, string]> = [
  ['employees', 'email'], ['employees', 'employee_code'],
  ['departments', 'name'], ['departments', 'code'],
  ['shift_types', 'name'],
  ['leave_types', 'name'], ['leave_types', 'code'],
  ['document_categories', 'name'],
  ['support_tickets', 'ticket_number'],
];

/**
 * Phase 3 multi-tenancy migration. Idempotent: safe to run on every boot and
 * on a pre-Phase-3 database. Existing rows are backfilled into a default
 * company (named from the existing company_name setting, else 'My Company')
 * on the business plan with no employee limit, so the current deployment
 * keeps working unchanged. NOTE: this is application-level isolation; enable
 * Postgres RLS as defence-in-depth before exposing the DB to other clients.
 */
async function migrateMultiTenancy(db: DB): Promise<void> {
  const ts = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  // Billing columns for databases created before Stripe billing existed.
  // Companies that already exist when the columns are first added are the
  // legacy deployment: mark them active/unlimited so nothing breaks. New
  // signups start as 'trialing' (set explicitly at signup).
  const billingCol = (await db.prepare(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'companies' AND column_name = 'subscription_status'`
  ).get()) as { column_name: string } | undefined;
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT NOT NULL DEFAULT ''`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT NOT NULL DEFAULT ''`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'none'`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS billing_interval TEXT NOT NULL DEFAULT 'annual'`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS trial_ends_at TEXT`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS current_period_end TEXT`);
  await db.exec(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS seats INTEGER NOT NULL DEFAULT 1`);
  if (!billingCol) {
    await db.exec(`UPDATE companies SET subscription_status = 'active' WHERE subscription_status = 'none'`);
  }
  for (const table of TENANT_TABLES) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS company_id BIGINT REFERENCES companies(id) ON DELETE CASCADE`);
  }

  // Default company for pre-existing data.
  let defaultCompany = (await db.prepare(`SELECT id FROM companies ORDER BY id ASC LIMIT 1`).get()) as { id: number } | undefined;
  if (!defaultCompany) {
    let name = 'My Company';
    try {
      const row = (await db.prepare(`SELECT value_json FROM app_settings WHERE key = 'company_name'`).get()) as { value_json: string } | undefined;
      if (row) {
        const parsed = JSON.parse(row.value_json);
        if (typeof parsed === 'string' && parsed.trim()) name = parsed.trim();
      }
    } catch { /* keep default name */ }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-company';
    const res = await db.prepare(
      `INSERT INTO companies (name, slug, status, plan, employee_limit, brand_color, logo_path, subscription_status, created_at, updated_at)
       VALUES (?, ?, 'active', 'business', NULL, '#2563eb', '', 'active', ?, ?)`
    ).run(name, slug, ts, ts);
    defaultCompany = { id: Number(res.lastInsertRowid) };
  }
  const cid = defaultCompany.id;

  // Backfill child tables from their parents first (correct even if a future
  // partial migration left mixed data), then everything else to the default.
  const childBackfills: Array<[string, string]> = [
    ['employees', `UPDATE employees e SET company_id = u.company_id FROM users u WHERE e.company_id IS NULL AND e.user_id = u.id AND u.company_id IS NOT NULL`],
    ['employment_history', `UPDATE employment_history x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['employee_onboarding_items', `UPDATE employee_onboarding_items x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['sessions', `UPDATE sessions x SET company_id = u.company_id FROM users u WHERE x.company_id IS NULL AND x.user_id = u.id AND u.company_id IS NOT NULL`],
    ['login_events', `UPDATE login_events x SET company_id = u.company_id FROM users u WHERE x.company_id IS NULL AND x.user_id = u.id AND u.company_id IS NOT NULL`],
    ['shift_assignments', `UPDATE shift_assignments x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['employee_availability', `UPDATE employee_availability x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['shift_swaps', `UPDATE shift_swaps x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.requester_employee_id = e.id AND e.company_id IS NOT NULL`],
    ['attendance_records', `UPDATE attendance_records x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['attendance_breaks', `UPDATE attendance_breaks x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['attendance_corrections', `UPDATE attendance_corrections x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['timesheet_import_errors', `UPDATE timesheet_import_errors x SET company_id = i.company_id FROM timesheet_imports i WHERE x.company_id IS NULL AND x.import_id = i.id AND i.company_id IS NOT NULL`],
    ['leave_requests', `UPDATE leave_requests x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['task_assignments', `UPDATE task_assignments x SET company_id = t.company_id FROM tasks t WHERE x.company_id IS NULL AND x.task_id = t.id AND t.company_id IS NOT NULL`],
    ['task_comments', `UPDATE task_comments x SET company_id = t.company_id FROM tasks t WHERE x.company_id IS NULL AND x.task_id = t.id AND t.company_id IS NOT NULL`],
    ['documents', `UPDATE documents x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.owner_employee_id = e.id AND e.company_id IS NOT NULL`],
    ['document_verification_history', `UPDATE document_verification_history x SET company_id = d.company_id FROM documents d WHERE x.company_id IS NULL AND x.document_id = d.id AND d.company_id IS NOT NULL`],
    ['payslips', `UPDATE payslips x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['notifications', `UPDATE notifications x SET company_id = u.company_id FROM users u WHERE x.company_id IS NULL AND x.user_id = u.id AND u.company_id IS NOT NULL`],
    ['support_tickets', `UPDATE support_tickets x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
    ['support_messages', `UPDATE support_messages x SET company_id = t.company_id FROM support_tickets t WHERE x.company_id IS NULL AND x.ticket_id = t.id AND t.company_id IS NOT NULL`],
    ['announcement_reads', `UPDATE announcement_reads x SET company_id = a.company_id FROM announcements a WHERE x.company_id IS NULL AND x.announcement_id = a.id AND a.company_id IS NOT NULL`],
    ['audit_logs', `UPDATE audit_logs x SET company_id = u.company_id FROM users u WHERE x.company_id IS NULL AND x.actor_user_id = u.id AND u.company_id IS NOT NULL`],
    ['account_invites', `UPDATE account_invites x SET company_id = u.company_id FROM users u WHERE x.company_id IS NULL AND x.user_id = u.id AND u.company_id IS NOT NULL`],
    ['candidates', `UPDATE candidates x SET company_id = o.company_id FROM job_openings o WHERE x.company_id IS NULL AND x.opening_id = o.id AND o.company_id IS NOT NULL`],
    ['candidate_interviews', `UPDATE candidate_interviews x SET company_id = c.company_id FROM candidates c WHERE x.company_id IS NULL AND x.candidate_id = c.id AND c.company_id IS NOT NULL`],
    ['candidate_notes', `UPDATE candidate_notes x SET company_id = c.company_id FROM candidates c WHERE x.company_id IS NULL AND x.candidate_id = c.id AND c.company_id IS NOT NULL`],
    ['document_acceptances', `UPDATE document_acceptances x SET company_id = d.company_id FROM documents d WHERE x.company_id IS NULL AND x.document_id = d.id AND d.company_id IS NOT NULL`],
    ['reminder_log', `UPDATE reminder_log x SET company_id = e.company_id FROM employees e WHERE x.company_id IS NULL AND x.employee_id = e.id AND e.company_id IS NOT NULL`],
  ];
  for (const [, sql] of childBackfills) await db.exec(sql);
  for (const table of TENANT_TABLES) {
    await db.exec(`UPDATE ${table} SET company_id = ${cid} WHERE company_id IS NULL`);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_company ON ${table}(company_id)`);
  }

  // Convert global UNIQUE constraints to per-company composite unique indexes.
  for (const [table, column] of PER_COMPANY_UNIQUES) {
    const constraints = (await db.prepare(
      `SELECT con.conname AS name
       FROM pg_constraint con
       JOIN pg_class rel ON rel.oid = con.conrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       WHERE rel.relname = ? AND ns.nspname = current_schema() AND con.contype = 'u'
         AND array_length(con.conkey, 1) = 1
         AND (SELECT attname FROM pg_attribute WHERE attrelid = rel.oid AND attnum = con.conkey[1]) = ?`
    ).all(table, column)) as { name: string }[];
    for (const c of constraints) {
      await db.exec(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS "${c.name}"`);
    }
    await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_${table}_company_${column} ON ${table}(company_id, ${column})`);
  }

  // app_settings: primary key (key) -> (company_id, key)
  const pkCols = (await db.prepare(
    `SELECT att.attname AS name
     FROM pg_constraint con
     JOIN pg_class rel ON rel.oid = con.conrelid
     JOIN pg_namespace ns ON ns.oid = rel.relnamespace
     JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
     WHERE rel.relname = 'app_settings' AND ns.nspname = current_schema() AND con.contype = 'p'`
  ).all()) as { name: string }[];
  if (!(pkCols.length === 2 && pkCols.some((c) => c.name === 'company_id'))) {
    await db.exec(`ALTER TABLE app_settings DROP CONSTRAINT IF EXISTS app_settings_pkey`);
    await db.exec(`ALTER TABLE app_settings ALTER COLUMN company_id SET NOT NULL`);
    await db.exec(`ALTER TABLE app_settings ADD PRIMARY KEY (company_id, key)`);
  }

  for (const table of COMPANY_ID_NOT_NULL) {
    if (table === 'app_settings') continue;
    await db.exec(`ALTER TABLE ${table} ALTER COLUMN company_id SET NOT NULL`);
  }
}

/**
 * Postgres Row-Level Security (defence-in-depth under the app-layer
 * company_id filters). Idempotent; safe on every boot.
 *
 * Policy on every tenant table (+ companies, billing_events):
 *   company_id = app.current_company_id  OR  app.bypass_rls = 'on'
 * Unset/empty current_company_id matches nothing (fail closed).
 * FORCE means even the table owner is subject to policies — but superusers
 * and roles with BYPASSRLS always bypass, so production must connect as a
 * dedicated non-owner app role (see README "Row-Level Security" for the
 * exact Supabase role setup and rollout). checkRlsEnforcement() warns at
 * startup when the connected role would bypass.
 */
export async function enableRowLevelSecurity(db: DB): Promise<void> {
  const tenantPredicate = `(
    current_setting('app.bypass_rls', true) = 'on'
    OR company_id = NULLIF(current_setting('app.current_company_id', true), '')::bigint
  )`;
  const companiesPredicate = `(
    current_setting('app.bypass_rls', true) = 'on'
    OR id = NULLIF(current_setting('app.current_company_id', true), '')::bigint
  )`;
  for (const table of [...TENANT_TABLES, 'billing_events']) {
    await db.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await db.exec(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    await db.exec(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`);
    await db.exec(
      `CREATE POLICY tenant_isolation ON ${table} USING ${tenantPredicate} WITH CHECK ${tenantPredicate}`
    );
  }
  await db.exec(`ALTER TABLE companies ENABLE ROW LEVEL SECURITY`);
  await db.exec(`ALTER TABLE companies FORCE ROW LEVEL SECURITY`);
  await db.exec(`DROP POLICY IF EXISTS tenant_isolation ON companies`);
  await db.exec(
    `CREATE POLICY tenant_isolation ON companies USING ${companiesPredicate} WITH CHECK ${companiesPredicate}`
  );
  // Global reference data: readable by the app, writable only via bypass
  // (seed/migrations), so a compromised app query cannot rewrite roles.
  for (const table of ['roles', 'permissions', 'role_permissions']) {
    await db.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await db.exec(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    await db.exec(`DROP POLICY IF EXISTS reference_read ON ${table}`);
    await db.exec(
      `CREATE POLICY reference_read ON ${table}
       USING (true)
       WITH CHECK (current_setting('app.bypass_rls', true) = 'on')`
    );
  }
  // Grant the dedicated app role (if it has been created) least-privilege DML.
  const appRole = (await db.prepare(`SELECT 1 AS ok FROM pg_roles WHERE rolname = 'skm_app'`).get()) as
    | { ok: number }
    | undefined;
  if (appRole) {
    const schemaRow = (await db.prepare(`SELECT current_schema() AS schema`).get()) as { schema: string };
    const schema = schemaRow.schema.replace(/"/g, '');
    await db.exec(`GRANT USAGE ON SCHEMA "${schema}" TO skm_app`);
    await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO skm_app`);
    await db.exec(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO skm_app`);
  }
}

export interface RlsStatus {
  role: string;
  isSuperuser: boolean;
  bypassRls: boolean;
  ownsTenantTables: boolean;
  /** True only when policies will actually be enforced for this connection. */
  enforced: boolean;
}

export async function checkRlsEnforcement(db: DB): Promise<RlsStatus> {
  const row = (await db.prepare(
    `SELECT current_user AS role,
            (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
            (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass_rls,
            EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = current_schema()
                      AND tablename = 'employees' AND tableowner = current_user) AS owns_tables`
  ).get()) as { role: string; is_superuser: boolean; bypass_rls: boolean; owns_tables: boolean };
  const status: RlsStatus = {
    role: row.role,
    isSuperuser: Boolean(row.is_superuser),
    bypassRls: Boolean(row.bypass_rls),
    ownsTenantTables: Boolean(row.owns_tables),
    enforced: !row.is_superuser && !row.bypass_rls,
  };
  if (!status.enforced) {
    console.warn(
      `[RLS WARNING] Database role "${status.role}" ${status.isSuperuser ? 'is a superuser' : 'has BYPASSRLS'}, ` +
        'so Row-Level Security policies are NOT enforced on this connection. ' +
        'App-layer tenant filtering still applies. For full enforcement, connect the app as the ' +
        'non-owner skm_app role — see README "Row-Level Security (RLS) & database roles".'
    );
  }
  return status;
}

export async function initializeDatabase(db: DB): Promise<void> {
  // Migrations run cross-tenant by definition: explicit allowlisted bypass.
  return runWithRlsBypass('database migrations (initializeDatabase)', async () => {
    await initializeDatabaseInner(db);
  });
}

async function initializeDatabaseInner(db: DB): Promise<void> {
  await db.exec(SCHEMA_SQL);
  await migrateMultiTenancy(db);
  // Incremental migrations for existing Postgres deployments.
  await ensureColumn(db, 'employees', 'ni_number', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'share_code', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'passport_number', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'passport_expiry_date', 'TEXT');
  await ensureColumn(db, 'employees', 'right_to_work_status', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'visa_type', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'visa_expiry_date', 'TEXT');
  // Last: policies reference company_id, which must exist + be backfilled.
  await enableRowLevelSecurity(db);
}

export async function withTransaction<T>(db: DB, fn: (tx: DB) => Promise<T> | T): Promise<T> {
  const client = await db.pool.connect();
  // Re-apply settings before each statement so a context switch inside the
  // transaction (e.g. webhook: bypass resolution -> tenant writes) is honoured.
  let appliedSettings = '';
  const execute: QueryExecutor = async (querySql, params) => {
    // Never run set_config inside an aborted transaction (savepoint recovery
    // must go first), and only re-apply when the context actually changed.
    if (/^\s*rollback\b/i.test(querySql)) appliedSettings = '';
    if (!/^\s*(savepoint|release|rollback)\b/i.test(querySql)) {
      const settings = tenantSettingsSql();
      if (settings !== appliedSettings) {
        await client.query(settings);
        appliedSettings = settings;
      }
    }
    return client.query(querySql, params);
  };
  const txDb: DB = {
    pool: db.pool,
    prepare(sql: string): PreparedStatement {
      return prepareWithExecutor(execute, sql, true);
    },
    async exec(sql: string): Promise<void> {
      await execute(sql, []);
    },
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await execute(convertPlaceholders(sql), params);
      return res.rows;
    },
    async close(): Promise<void> {
      // no-op for transaction-scoped db
    },
  };

  try {
    await client.query(`BEGIN; ${tenantSettingsSql()}`);
    const result = await fn(txDb);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}
