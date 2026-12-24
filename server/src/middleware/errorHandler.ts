import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof Error && typeof (err as { status?: unknown }).status === 'number') {
    const status = (err as unknown as { status: number }).status;
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: err.message });
      return;
    }
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `File upload error: ${err.message}` });
    return;
  }
  if (err instanceof Error) {
    if (err.message.includes('not allowed for') || err.message.includes('UNIQUE constraint')) {
      const msg = err.message.includes('UNIQUE constraint')
        ? 'A record with this unique value already exists.'
        : err.message;
      res.status(400).json({ error: msg });
      return;
    }
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'An unexpected internal error occurred.' });
    return;
  }
  res.status(500).json({ error: 'An unexpected internal error occurred.' });
}
