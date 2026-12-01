import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { RoleCode } from '@biet/shared';
import { env } from '../config/env.js';

export interface SessionTokenPayload {
  sub: string;
  roleCode: RoleCode;
  institutionalId: string;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '12h' });
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload;
    if (!decoded.sub || !decoded.roleCode || !decoded.institutionalId) {
      return null;
    }
    return {
      sub: String(decoded.sub),
      roleCode: decoded.roleCode as RoleCode,
      institutionalId: String(decoded.institutionalId),
    };
  } catch {
    return null;
  }
}

export function signFileAccessToken(
  fileId: string,
  userId: string,
  ttlSeconds = 300
): string {
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${fileId}:${userId}:${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', env.fileSignSecret)
    .update(payload)
    .digest('hex');
  return `${expiresAt}.${sig}`;
}

export function verifyFileAccessToken(
  fileId: string,
  userId: string,
  token: string
): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expiresStr, providedSig] = parts;
  if (!expiresStr || !providedSig) return false;
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${fileId}:${userId}:${expiresAt}`;
  const expectedSig = crypto
    .createHmac('sha256', env.fileSignSecret)
    .update(payload)
    .digest('hex');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
