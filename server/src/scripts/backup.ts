import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config/env.js';

/** Locate pg_dump: PG_DUMP_PATH env, then PATH, then common Homebrew/Postgres.app locations. */
function findPgDump(): string {
  if (process.env.PG_DUMP_PATH) return process.env.PG_DUMP_PATH;
  const candidates = [
    '/opt/homebrew/opt/libpq/bin/pg_dump',
    '/usr/local/opt/libpq/bin/pg_dump',
    '/Applications/Postgres.app/Contents/Versions/latest/bin/pg_dump',
  ];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const p = path.join(dir, 'pg_dump');
    if (fs.existsSync(p)) return p;
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error('pg_dump not found. Install it (macOS: `brew install libpq`) or set PG_DUMP_PATH in .env');
  }
  return found;
}

function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(config.backupDir, `skm_ems_${stamp}.dump`);
  execFileSync(findPgDump(), ['--format=custom', '--file', destPath, config.databaseUrl], { stdio: 'inherit' });
  console.log(`Backup written: ${destPath}`);
}

main();
