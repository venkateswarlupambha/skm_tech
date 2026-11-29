import path from 'node:path';
import fs from 'node:fs';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  appOrigin: string;
  databaseUrl: string;
  storageDir: string;
  backupDir: string;
  sessionIdleMinutes: number;
  sessionMaxHours: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
  cookieSecure: boolean;
  seedSuperAdminUsername: string;
  seedSuperAdminEmail: string;
  seedSuperAdminPassword: string;
}

export function loadConfig(): AppConfig {
  const rootDir = process.cwd();
  const storageDir = path.resolve(rootDir, process.env.STORAGE_DIR || './storage');
  const backupDir = path.resolve(rootDir, process.env.BACKUP_DIR || './backups');
  const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '';

  fs.mkdirSync(storageDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  return {
    port: Number(process.env.PORT || 4000),
    nodeEnv: process.env.NODE_ENV || 'development',
    appOrigin: process.env.APP_ORIGIN || 'http://localhost:5173',
    databaseUrl,
    storageDir,
    backupDir,
    sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES || 480),
    sessionMaxHours: Number(process.env.SESSION_MAX_HOURS || 24),
    maxFailedLogins: Number(process.env.MAX_FAILED_LOGINS || 5),
    lockoutMinutes: Number(process.env.LOCKOUT_MINUTES || 15),
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    seedSuperAdminUsername: process.env.SEED_SUPER_ADMIN_USERNAME || 'superadmin',
    seedSuperAdminEmail: process.env.SEED_SUPER_ADMIN_EMAIL || 'superadmin@skmtech.local',
    seedSuperAdminPassword: process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMe@SKM2026!',
  };
}
