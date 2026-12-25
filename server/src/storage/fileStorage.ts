import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { Request, Response } from 'express';

export type StorageBucket = 'documents' | 'payslips' | 'imports' | 'attachments' | 'avatars' | 'company';

const ALLOWED_EXTENSIONS: Record<StorageBucket, Set<string>> = {
  documents: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.txt']),
  payslips: new Set(['.pdf', '.png', '.jpg', '.jpeg']),
  imports: new Set(['.csv', '.xlsx', '.xls']),
  attachments: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.png', '.jpg', '.jpeg', '.txt']),
  avatars: new Set(['.png', '.jpg', '.jpeg', '.webp']),
  company: new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']),
};

export function ensureStorageBuckets(baseDir: string): void {
  const buckets: StorageBucket[] = ['documents', 'payslips', 'imports', 'attachments', 'avatars', 'company'];
  for (const b of buckets) {
    fs.mkdirSync(path.join(baseDir, b), { recursive: true });
  }
}

export function createUploadMiddleware(baseDir: string, bucket: StorageBucket, maxBytes = 20 * 1024 * 1024) {
  ensureStorageBuckets(baseDir);
  const targetDir = path.join(baseDir, bucket);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, targetDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS[bucket].has(ext) ? ext : '';
      const unique = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${safeExt}`;
      cb(null, unique);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_EXTENSIONS[bucket].has(ext)) {
        cb(new Error(`File type "${ext || 'unknown'}" is not allowed for ${bucket}.`));
        return;
      }
      cb(null, true);
    },
  });
}

export function getRelativeStoragePath(baseDir: string, fullFilePath: string): string {
  return path.relative(path.resolve(baseDir), path.resolve(fullFilePath));
}

export function resolvePrivateStoragePath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolvedTarget;
}

export function removeStoredFile(baseDir: string, relativePath: string | null | undefined): void {
  if (!relativePath) return;
  try {
    const abs = resolvePrivateStoragePath(baseDir, relativePath);
    if (fs.existsSync(abs)) {
      fs.unlinkSync(abs);
    }
  } catch {
    // Ignore missing file on cleanup
  }
}

export function sendPrivateFile(
  _req: Request,
  res: Response,
  baseDir: string,
  relativePath: string,
  downloadName: string,
  mimeType: string,
  inline = false
): void {
  const absPath = resolvePrivateStoragePath(baseDir, relativePath);
  if (!fs.existsSync(absPath)) {
    res.status(404).json({ error: 'Stored file not found' });
    return;
  }
  const safeName = (downloadName || 'file').replace(/["\r\n]/g, '_');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`
  );
  res.sendFile(absPath);
}
