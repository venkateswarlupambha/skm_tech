import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Private file storage with two backends:
 *
 * 1. Supabase Storage (production / SaaS): when SUPABASE_URL and
 *    SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are set, uploads go
 *    to a PRIVATE bucket (SUPABASE_STORAGE_BUCKET, default
 *    "employee-documents"). The bucket is never public: the server uses the
 *    secret key server-side only, and files are streamed to the browser only
 *    after the existing auth/role/ownership checks in the routes.
 *    Stored paths look like: supabase://employee-documents/documents/<file>
 *
 * 2. Local disk (development fallback): files under STORAGE_DIR, stored paths
 *    are relative paths like documents/<file>. This keeps local dev and the
 *    test suite working with no live Supabase credentials.
 *
 * NOTE: this module was missing from the Git repository because the
 * unanchored `storage/` pattern in .gitignore also matched
 * `server/src/storage/`. A fresh clone therefore failed to typecheck, build,
 * test, or start. It is reconstructed here from its call sites and
 * .gitignore now anchors the runtime storage directory to the repo root.
 */

export const STORAGE_BUCKETS = [
  'company',
  'avatars',
  'documents',
  'payslips',
  'attachments',
  'imports',
] as const;

interface SupabaseStorageConfig {
  url: string;
  secretKey: string;
  bucket: string;
}

function supabaseConfig(): SupabaseStorageConfig | null {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !secretKey || url.includes('your-project')) return null;
  return { url, secretKey, bucket: process.env.SUPABASE_STORAGE_BUCKET || 'employee-documents' };
}

export function isSupabaseStorageEnabled(): boolean {
  return supabaseConfig() !== null;
}

const SUPABASE_PREFIX = 'supabase://';

function parseSupabasePath(storedPath: string): { bucket: string; key: string } | null {
  if (!storedPath.startsWith(SUPABASE_PREFIX)) return null;
  const rest = storedPath.slice(SUPABASE_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash < 0) return null;
  return { bucket: rest.slice(0, slash), key: rest.slice(slash + 1) };
}

async function supabaseFetch(cfg: SupabaseStorageConfig, pathname: string, init: RequestInit): Promise<globalThis.Response> {
  return fetch(`${cfg.url}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.secretKey}`,
      apikey: cfg.secretKey,
      ...((init.headers as Record<string, string>) || {}),
    },
  });
}

async function ensureSupabaseBucket(cfg: SupabaseStorageConfig): Promise<void> {
  try {
    await supabaseFetch(cfg, '/storage/v1/bucket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: cfg.bucket, name: cfg.bucket, public: false }),
    });
    // "already exists" errors are fine; other failures surface on upload.
  } catch {
    // Offline/dev: local fallback still works for existing local files.
  }
}

export function ensureStorageBuckets(storageDir: string): void {
  fs.mkdirSync(storageDir, { recursive: true });
  for (const bucket of STORAGE_BUCKETS) {
    fs.mkdirSync(path.join(storageDir, bucket), { recursive: true });
  }
  const cfg = supabaseConfig();
  if (cfg) void ensureSupabaseBucket(cfg);
}

/**
 * Resolve a stored path to a local file path. For Supabase-stored files the
 * object is downloaded to a temp file first (used by timesheet import, which
 * needs a real file to parse). Local paths are traversal-guarded.
 */
export async function resolvePrivateStoragePath(storageDir: string, storedPath: string): Promise<string> {
  const remote = parseSupabasePath(storedPath);
  if (remote) {
    const cfg = supabaseConfig();
    if (!cfg) throw new Error('Supabase Storage is not configured');
    const res = await supabaseFetch(
      cfg,
      `/storage/v1/object/${encodeURIComponent(remote.bucket)}/${remote.key.split('/').map(encodeURIComponent).join('/')}`,
      { method: 'GET' }
    );
    if (!res.ok) throw new Error(`Could not download stored file (${res.status})`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const tmp = path.join(os.tmpdir(), `teamware-${crypto.randomBytes(8).toString('hex')}-${path.basename(remote.key)}`);
    fs.writeFileSync(tmp, buffer);
    return tmp;
  }
  const root = path.resolve(storageDir);
  const absolute = path.resolve(root, storedPath);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return absolute;
}

export function getRelativeStoragePath(storageDir: string, absolutePath: string): string {
  if (absolutePath.startsWith(SUPABASE_PREFIX)) return absolutePath;
  return path.relative(path.resolve(storageDir), path.resolve(absolutePath));
}

export function removeStoredFile(storageDir: string, storedPath: string | null | undefined): void {
  if (!storedPath) return;
  const remote = parseSupabasePath(storedPath);
  if (remote) {
    const cfg = supabaseConfig();
    if (cfg) {
      void supabaseFetch(cfg, `/storage/v1/object/${encodeURIComponent(remote.bucket)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [remote.key] }),
      }).catch(() => undefined);
    }
    return;
  }
  try {
    const root = path.resolve(storageDir);
    const absolute = path.resolve(root, storedPath);
    if (absolute.startsWith(root + path.sep)) fs.rmSync(absolute, { force: true });
  } catch {
    // Best-effort cleanup must not fail the deleting request.
  }
}

function safeExtension(originalName: string): string {
  const ext = path.extname(originalName || '').toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : '';
}

/** Upload a buffer to the active backend; returns the stored path to save in the DB. */
export async function storeBuffer(
  storageDir: string,
  bucketFolder: string,
  filename: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const cfg = supabaseConfig();
  const key = `${bucketFolder}/${filename}`;
  if (cfg) {
    const res = await supabaseFetch(
      cfg,
      `/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`,
      { method: 'POST', headers: { 'Content-Type': mimeType, 'x-upsert': 'true' }, body: new Uint8Array(buffer) }
    );
    if (!res.ok) throw new Error(`Supabase Storage upload failed (${res.status})`);
    return `${SUPABASE_PREFIX}${cfg.bucket}/${key}`;
  }
  const dir = path.join(storageDir, bucketFolder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), buffer);
  return key;
}

type MulterInstance = ReturnType<typeof multer>;

/**
 * Multer upload middleware. Files always land on local disk first (multer);
 * when Supabase Storage is configured they are then moved to the private
 * bucket and `file.path` is rewritten to the supabase:// stored path, so all
 * existing routes keep working unchanged on either backend.
 */
export function createUploadMiddleware(storageDir: string, bucket: string, maxBytes: number) {
  const destination = path.join(storageDir, bucket);
  fs.mkdirSync(destination, { recursive: true });
  const upload: MulterInstance = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, destination),
      filename: (_req, file, cb) => {
        cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${safeExtension(file.originalname)}`);
      },
    }),
    limits: { fileSize: maxBytes },
  });

  const wrap = (handler: RequestHandler): RequestHandler =>
    (req: Request, res: Response, next: NextFunction) => {
      handler(req, res, async (err?: unknown) => {
        if (err) return next(err as Error);
        const cfg = supabaseConfig();
        if (!cfg) return next();
        try {
          const files: Express.Multer.File[] = [
            ...((req.files as Express.Multer.File[] | undefined) || []),
            ...(req.file ? [req.file] : []),
          ];
          for (const file of files) {
            const buffer = fs.readFileSync(file.path);
            const stored = await storeBuffer(storageDir, bucket, path.basename(file.path), buffer, file.mimetype || 'application/octet-stream');
            fs.rmSync(file.path, { force: true });
            file.path = stored;
          }
          next();
        } catch (uploadErr) {
          next(uploadErr as Error);
        }
      });
    };

  return {
    single: (field: string) => wrap(upload.single(field)),
    array: (field: string, maxCount?: number) => wrap(upload.array(field, maxCount)),
    fields: (fields: multer.Field[]) => wrap(upload.fields(fields)),
    none: () => wrap(upload.none()),
    any: () => wrap(upload.any()),
  };
}

function contentDisposition(inline: boolean, downloadName: string): string {
  const fallback = (downloadName || 'file').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(downloadName || 'file');
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function sendPrivateFile(
  _req: Request,
  res: Response,
  storageDir: string,
  storedPath: string | null | undefined,
  downloadName: string,
  mimeType: string,
  inline = false
): void {
  if (!storedPath) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  const setHeaders = () => {
    res.setHeader('Content-Type', mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(inline, downloadName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
  };

  const remote = parseSupabasePath(storedPath);
  if (remote) {
    const cfg = supabaseConfig();
    if (!cfg) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    void (async () => {
      try {
        const upstream = await supabaseFetch(
          cfg,
          `/storage/v1/object/${encodeURIComponent(remote.bucket)}/${remote.key.split('/').map(encodeURIComponent).join('/')}`,
          { method: 'GET' }
        );
        if (!upstream.ok || !upstream.body) {
          res.status(404).json({ error: 'File not found' });
          return;
        }
        setHeaders();
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Length', String(buffer.length));
        res.end(buffer);
      } catch {
        if (!res.headersSent) res.status(502).json({ error: 'Could not retrieve file from storage' });
      }
    })();
    return;
  }

  const root = path.resolve(storageDir);
  const absolute = path.resolve(root, storedPath);
  if (!absolute.startsWith(root + path.sep) || !fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  setHeaders();
  fs.createReadStream(absolute).pipe(res);
}
