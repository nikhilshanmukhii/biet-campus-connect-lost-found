import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
} from '@biet/shared';
import { env } from '../config/env.js';

export type UploadKind = 'PUBLIC_IMAGE' | 'CLAIM_EVIDENCE';

export interface ValidatedUpload {
  id: string;
  storageKey: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  visibility: 'PUBLIC_SAFE' | 'PRIVATE_ADMIN';
}

const ALLOWED_EXT_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export function detectMagicMimeType(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

export function validateUploadBuffer(params: {
  buffer: Buffer;
  originalFilename: string;
  declaredMimeType?: string;
  kind: UploadKind;
}): { ok: true; mimeType: string; extension: string } | { ok: false; error: string } {
  const { buffer, originalFilename, kind } = params;

  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'Uploaded file is empty' };
  }
  if (buffer.length > MAX_UPLOAD_SIZE_BYTES) {
    return {
      ok: false,
      error: `File exceeds maximum allowed size of ${MAX_UPLOAD_SIZE_BYTES / (1024 * 1024)} MB`,
    };
  }

  const ext = path.extname(originalFilename).toLowerCase();
  const allowedExts =
    kind === 'PUBLIC_IMAGE'
      ? ['.jpg', '.jpeg', '.png', '.webp']
      : ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];

  if (!allowedExts.includes(ext)) {
    return {
      ok: false,
      error: `Unsupported file extension "${ext}". Allowed: ${allowedExts.join(', ')}`,
    };
  }

  const detectedMime = detectMagicMimeType(buffer);
  if (!detectedMime) {
    return {
      ok: false,
      error: 'Invalid or unrecognized file content (magic-byte check failed)',
    };
  }

  const allowedMimes: readonly string[] =
    kind === 'PUBLIC_IMAGE'
      ? ALLOWED_IMAGE_MIME_TYPES
      : ALLOWED_EVIDENCE_MIME_TYPES;

  if (!allowedMimes.includes(detectedMime)) {
    return {
      ok: false,
      error: `Detected content type "${detectedMime}" is not allowed for ${kind}`,
    };
  }

  // Check extension vs magic bytes consistency
  const normalizedExt = ext === '.jpeg' ? '.jpg' : ext;
  if (ALLOWED_EXT_MAP[detectedMime] !== normalizedExt) {
    return {
      ok: false,
      error: `File extension "${ext}" does not match actual file signature (${detectedMime})`,
    };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    extension: normalizedExt,
  };
}

export async function saveValidatedUpload(params: {
  buffer: Buffer;
  originalFilename: string;
  declaredMimeType?: string;
  kind: UploadKind;
}): Promise<ValidatedUpload> {
  const check = validateUploadBuffer(params);
  if (!check.ok) {
    throw new UploadValidationError(check.error);
  }

  const id = crypto.randomUUID();
  const visibility =
    params.kind === 'PUBLIC_IMAGE' ? 'PUBLIC_SAFE' : 'PRIVATE_ADMIN';
  const bucketDir =
    visibility === 'PUBLIC_SAFE' ? 'public-safe' : 'private-admin';
  const storageKey = `${bucketDir}/${id}${check.extension}`;
  const fullPath = path.join(env.uploadDir, storageKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);

  return {
    id,
    storageKey,
    extension: check.extension,
    mimeType: check.mimeType,
    sizeBytes: params.buffer.length,
    visibility,
  };
}

export async function readUploadFile(storageKey: string): Promise<Buffer> {
  const safePath = path.resolve(env.uploadDir, storageKey);
  const rootPath = path.resolve(env.uploadDir);
  if (!safePath.startsWith(rootPath + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return fs.readFile(safePath);
}

export class UploadValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'UploadValidationError';
  }
}
