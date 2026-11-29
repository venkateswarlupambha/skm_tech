import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config/env.js';

function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(config.backupDir, `skm_ems_${stamp}.dump`);
  execFileSync('pg_dump', ['--format=custom', '--file', destPath, config.databaseUrl], { stdio: 'inherit' });
  console.log(`Backup written: ${destPath}`);
}

main();
