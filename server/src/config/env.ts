import path from 'node:path';
import fs from 'node:fs';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  appOrigin: string;
  databaseUrl: string;
  /** Owner/migration role URL (DDL + seed). Runtime DATABASE_URL should be the non-owner skm_app role so RLS is enforced. */
  migrationDatabaseUrl?: string;
  storageDir: string;
  backupDir: string;
  sessionIdleMinutes: number;
  sessionMaxHours: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
  cookieSecure: boolean;
  seedAdminUsername: string;
  seedAdminEmail: string;
  seedAdminPassword: string;
  appPublicUrl?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPass?: string;
  mailFrom?: string;
  stripeSecretKey?: string;
  /** Free mode: no Stripe key and BILLING_MODE is not 'demo'. Everything is
      free and unlimited; billing screens are hidden. Adding STRIPE_SECRET_KEY
      switches paid billing back on. */
  freeMode?: boolean;
  stripeWebhookSecret?: string;
  /** Stripe Price IDs keyed `${plan}_${interval}`, from STRIPE_PRICE_* env vars. */
  stripePrices?: Record<string, string>;
  /** Emails allowed into the platform/vendor support console (cross-tenant).
   *  From PLATFORM_ADMIN_EMAILS (comma-separated). Empty = nobody. */
  platformAdminEmails?: string[];
  /** Encrypts 2FA secrets at rest (AES-256-GCM). Set a long random value in
   *  production; changing it invalidates existing 2FA secrets. */
  appSecret?: string;
  /** Automatic daily reminders scheduler (in-process). Default on;
   *  REMINDERS_ENABLED=false turns it off (manual "Run now" still works). */
  remindersEnabled?: boolean;
  /** Daily reminder time "HH:MM" in reminderTimezone (default 07:00 Europe/London). */
  reminderTime?: string;
  reminderTimezone?: string;
  /** Optional override: run at this UTC hour instead (REMINDER_HOUR_UTC, 0-23). */
  reminderHourUtc?: number | null;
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
    migrationDatabaseUrl: process.env.MIGRATION_DATABASE_URL || '',
    storageDir,
    backupDir,
    sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES || 480),
    sessionMaxHours: Number(process.env.SESSION_MAX_HOURS || 24),
    maxFailedLogins: Number(process.env.MAX_FAILED_LOGINS || 5),
    lockoutMinutes: Number(process.env.LOCKOUT_MINUTES || 15),
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    seedAdminUsername: process.env.SEED_ADMIN_USERNAME || 'admin1',
    seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@teamware.local',
    // No hard-coded fallback password: a fresh install must set
    // SEED_ADMIN_PASSWORD in .env (seed refuses to create the first
    // admin without one).
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
    appPublicUrl: (process.env.APP_PUBLIC_URL || process.env.APP_ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpSecure: process.env.SMTP_SECURE === 'true',
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    mailFrom: process.env.MAIL_FROM || '',
    appSecret: process.env.APP_SECRET || '',
    remindersEnabled: process.env.REMINDERS_ENABLED !== 'false',
    reminderTime: process.env.REMINDER_TIME || '07:00',
    reminderTimezone: process.env.REMINDER_TIMEZONE || 'Europe/London',
    reminderHourUtc: process.env.REMINDER_HOUR_UTC !== undefined && process.env.REMINDER_HOUR_UTC !== ''
      ? Number(process.env.REMINDER_HOUR_UTC)
      : null,
    platformAdminEmails: (process.env.PLATFORM_ADMIN_EMAILS || '')
      .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
    freeMode: !process.env.STRIPE_SECRET_KEY && (process.env.BILLING_MODE || 'free') !== 'demo',
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    stripePrices: {
      starter_monthly: process.env.STRIPE_PRICE_STARTER_MONTHLY || '',
      starter_annual: process.env.STRIPE_PRICE_STARTER_ANNUAL || '',
      growth_monthly: process.env.STRIPE_PRICE_GROWTH_MONTHLY || '',
      growth_annual: process.env.STRIPE_PRICE_GROWTH_ANNUAL || '',
      business_monthly: process.env.STRIPE_PRICE_BUSINESS_MONTHLY || '',
      business_annual: process.env.STRIPE_PRICE_BUSINESS_ANNUAL || '',
    },
  };
}
