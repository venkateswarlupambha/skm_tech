import path from 'node:path';
import fs from 'node:fs';
import { loadConfig } from '../config/env.js';
import { createDatabase } from '../db/database.js';

const config = loadConfig();
fs.mkdirSync(config.backupDir, { recursive: true });
const db = createDatabase(config.dbPath);
const filename = `skm_ems_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
const destPath = path.join(config.backupDir, filename);
db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
db.close();
console.log(`Backup written to ${destPath}`);
