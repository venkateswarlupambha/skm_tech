import crypto from 'node:crypto';
import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { runWithRlsBypass } from '../db/tenantContext.js';

/** Scrub anything that looks like a secret/personal identifier from error text. */
export function scrubErrorText(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(token|password|secret|authorization|cookie|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[hex]')
    .replace(/\b\d{6,}\b/g, '[number]')
    .slice(0, 2000);
}

export interface ErrorLogInput {
  source: 'client' | 'server';
  message: string;
  stack?: string;
  companyId?: number | null;
  userId?: number | null;
  pageUrl?: string;
}

/**
 * Record a client/server error, deduplicated by fingerprint (source +
 * scrubbed message + top stack frame). Stores no request payloads/secrets.
 * Writes run under an explicit RLS bypass because server errors may occur
 * outside any tenant context; reads are platform-admin only.
 * (Optional future: forward to Sentry when SENTRY_DSN is configured.)
 */
export async function recordError(db: DB, input: ErrorLogInput): Promise<void> {
  const message = scrubErrorText(String(input.message || 'Unknown error')).slice(0, 500);
  const stackSample = scrubErrorText(String(input.stack || '').split('\n').slice(0, 6).join('\n'));
  const stackHash = crypto.createHash('sha256').update(stackSample).digest('hex').slice(0, 32);
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${input.source}|${message}|${stackSample.split('\n')[1] || ''}`)
    .digest('hex');
  const ts = nowIso();
  await runWithRlsBypass('error log write (platform error visibility)', async () => {
    await db.prepare(
      `INSERT INTO error_logs (fingerprint, source, message, stack_hash, stack_sample, company_id, user_id, page_url, occurrence_count, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT (fingerprint) DO UPDATE SET
         occurrence_count = error_logs.occurrence_count + 1,
         last_seen_at = EXCLUDED.last_seen_at,
         company_id = COALESCE(EXCLUDED.company_id, error_logs.company_id),
         user_id = COALESCE(EXCLUDED.user_id, error_logs.user_id),
         page_url = CASE WHEN EXCLUDED.page_url <> '' THEN EXCLUDED.page_url ELSE error_logs.page_url END`
    ).run(
      fingerprint, input.source, message, stackHash, stackSample,
      input.companyId ?? null, input.userId ?? null,
      String(input.pageUrl || '').slice(0, 500), ts, ts
    );
  });
}
