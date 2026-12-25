import pg, { Pool, PoolClient, QueryResultRow } from 'pg';
import { SCHEMA_SQL } from './schema.js';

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
  'is_cancelled','is_approved','is_verified','has_attachment','is_billable','is_locked'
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

function prepareWithQueryable(queryable: Queryable, sql: string): PreparedStatement {
  const converted = convertPlaceholders(sql);
  const isInsertStmt = isInsert(converted);
  const returning = hasReturning(converted);
  const execSql = isInsertStmt && !returning ? `${converted} RETURNING id` : converted;

  const isClient = typeof (queryable as PoolClient).release === 'function';
  let sp = 0;
  const runQuery = async (querySql: string, params: unknown[]) => {
    const coerced = coerceParams(sql, params);
    if (!isClient) {
      try {
        return await queryable.query(querySql, coerced);
      } catch (err: any) {
        if (isInsertStmt && !returning && err?.code === '42703') {
          return await queryable.query(converted, coerced);
        }
        throw err;
      }
    }
    const savepoint = `sp_${++sp}`;
    await queryable.query(`SAVEPOINT ${savepoint}`);
    try {
      const res = await queryable.query(querySql, coerced);
      await queryable.query(`RELEASE SAVEPOINT ${savepoint}`);
      return res;
    } catch (err: any) {
      await queryable.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await queryable.query(`RELEASE SAVEPOINT ${savepoint}`);
      if (isInsertStmt && !returning && err?.code === '42703') {
        const savepoint2 = `sp_${++sp}`;
        await queryable.query(`SAVEPOINT ${savepoint2}`);
        try {
          const res = await queryable.query(converted, coerced);
          await queryable.query(`RELEASE SAVEPOINT ${savepoint2}`);
          return res;
        } catch (err2) {
          await queryable.query(`ROLLBACK TO SAVEPOINT ${savepoint2}`);
          await queryable.query(`RELEASE SAVEPOINT ${savepoint2}`);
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

  const db: DB = {
    pool,
    prepare(sql: string): PreparedStatement {
      return prepareWithQueryable(pool, sql);
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await pool.query<T>(convertPlaceholders(sql), params);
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

export async function initializeDatabase(db: DB): Promise<void> {
  await db.exec(SCHEMA_SQL);
  // Incremental migrations for existing Postgres deployments.
  await ensureColumn(db, 'employees', 'ni_number', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'share_code', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'passport_number', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'passport_expiry_date', 'TEXT');
  await ensureColumn(db, 'employees', 'right_to_work_status', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'visa_type', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'visa_expiry_date', 'TEXT');
}

/**
 * Runs fn inside BEGIN/COMMIT on one pooled connection. Every query that must be
 * part of the transaction has to go through the `tx` handle passed to fn (route
 * code names it `db` to shadow the pool), otherwise it runs outside the transaction.
 */
export async function withTransaction<T>(db: DB, fn: (tx: DB) => Promise<T> | T): Promise<T> {
  const client = await db.pool.connect();
  const txDb: DB = {
    pool: db.pool,
    prepare(sql: string): PreparedStatement {
      return prepareWithQueryable(client, sql);
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await client.query<T>(convertPlaceholders(sql), params);
      return res.rows;
    },
    async close(): Promise<void> {
      // no-op for transaction-scoped db
    },
  };

  try {
    await client.query('BEGIN');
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
