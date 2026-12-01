import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { UploadValidationError } from '../utils/uploads.js';

export class HttpError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.flatten(),
    });
    return;
  }

  if (err instanceof UploadValidationError || err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err instanceof HttpError && err.details ? { details: err.details } : {}),
    });
    return;
  }

  const errObj = err as { code?: string; message?: string };
  if (errObj?.code === '23505') {
    res.status(409).json({ error: 'Record already exists (duplicate constraint)', detail: errObj.message });
    return;
  }

  if (errObj?.message?.includes('strictly append-only')) {
    res.status(403).json({ error: errObj.message });
    return;
  }

  if (errObj?.code === '42501') {
    res.status(403).json({ error: 'Database policy denied this operation' });
    return;
  }

  console.error('Unhandled API Error:', err);
  res.status(500).json({ error: 'Internal server error' });
}
