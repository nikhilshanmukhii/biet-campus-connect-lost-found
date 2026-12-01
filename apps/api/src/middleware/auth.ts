import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, RoleCode } from '@biet/shared';
import { ADMIN_ROLES, getInterfaceForRole } from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { verifySessionToken } from '../utils/jwt.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const SESSION_COOKIE_NAME = 'biet_session';

export function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function createAuthMiddleware(db: AppDatabase) {
  return async function attachUser(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const token = extractToken(req);
      if (!token) {
        next();
        return;
      }

      const payload = verifySessionToken(token);
      if (!payload) {
        next();
        return;
      }

      const user = await db.withContext({ authLookup: true }, async (tx) => {
        const res = await tx.query<{
          id: string;
          institutional_id: string;
          full_name: string;
          email: string;
          phone: string | null;
          department: string | null;
          role_code: RoleCode;
          role_name: string;
          status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
          created_at: string;
        }>(
          `SELECT u.id, u.institutional_id, u.full_name, u.email, u.phone, u.department,
                  r.code AS role_code, r.name AS role_name, u.status, u.created_at::text
           FROM users u
           JOIN roles r ON r.id = u.role_id
           WHERE u.id = $1`,
          [payload.sub]
        );
        return res.rows[0] ?? null;
      });

      if (user && user.status === 'ACTIVE') {
        req.user = {
          id: user.id,
          institutionalId: user.institutional_id,
          fullName: user.full_name,
          email: user.email,
          phone: user.phone,
          department: user.department,
          roleCode: user.role_code,
          roleName: user.role_name,
          interfaceTarget: getInterfaceForRole(user.role_code),
          status: user.status,
          createdAt: user.created_at,
        };
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!ADMIN_ROLES.includes(req.user.roleCode)) {
    res.status(403).json({
      error: 'Forbidden: Administrator privileges are required for this endpoint',
    });
    return;
  }
  next();
}

export function requireSystemOwner(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.roleCode !== 'SYSTEM_OWNER') {
    res.status(403).json({
      error: 'Forbidden: Only the System Owner may perform this action',
    });
    return;
  }
  next();
}
