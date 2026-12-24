import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config/env.js';

function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(config.backupDir, `teamware_${stamp}.dump`);
  // pg_dump needs a role that can read every tenant: prefer the migration/owner URL.
  execFileSync('pg_dump', ['--format=custom', '--file', destPath, config.migrationDatabaseUrl || config.databaseUrl], { stdio: 'inherit' });
  console.log(`Backup written: ${destPath}`);
}

main();
