import { Router } from 'express';
import {
  getHomeRouteForRole,
  getInterfaceForRole,
  loginSchema,
  updateProfileSchema,
  type AuthUser,
  type RoleCode,
} from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { signSessionToken } from '../utils/jwt.js';
import { verifyPassword } from '../utils/password.js';

export function createAuthRouter(db: AppDatabase): Router {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const identifier = parsed.identifier.trim();

      const row = await db.withContext({ authLookup: true }, async (tx) => {
        const result = await tx.query<{
          id: string;
          institutional_id: string;
          full_name: string;
          email: string;
          phone: string | null;
          department: string | null;
          role_code: RoleCode;
          role_name: string;
          password_hash: string;
          status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
          created_at: string;
        }>(
          `SELECT u.id, u.institutional_id, u.full_name, u.email, u.phone, u.department,
                  r.code AS role_code, r.name AS role_name, u.password_hash, u.status, u.created_at::text
           FROM users u
           JOIN roles r ON r.id = u.role_id
           WHERE LOWER(u.institutional_id) = LOWER($1) OR LOWER(u.email) = LOWER($1)
           LIMIT 1`,
          [identifier]
        );
        return result.rows[0] ?? null;
      });

      if (!row) {
        res.status(401).json({ error: 'Invalid institutional ID/email or password' });
        return;
      }

      if (row.status !== 'ACTIVE') {
        res.status(403).json({
          error: `Account is currently ${row.status}. Contact BIET Lost & Found Administrator.`,
        });
        return;
      }

      const validPassword = await verifyPassword(row.password_hash, parsed.password);
      if (!validPassword) {
        res.status(401).json({ error: 'Invalid institutional ID/email or password' });
        return;
      }

      const token = signSessionToken({
        sub: row.id,
        roleCode: row.role_code,
        institutionalId: row.institutional_id,
      });

      const user: AuthUser = {
        id: row.id,
        institutionalId: row.institutional_id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        department: row.department,
        roleCode: row.role_code,
        roleName: row.role_name,
        interfaceTarget: getInterfaceForRole(row.role_code),
        status: row.status,
        createdAt: row.created_at,
      };

      res.cookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 12 * 60 * 60 * 1000,
        path: '/',
      });

      res.json({
        user,
        redirectTo: getHomeRouteForRole(row.role_code),
        token,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({
      user: req.user,
      redirectTo: getHomeRouteForRole(req.user.roleCode),
    });
  });

  router.patch('/profile', requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const body = updateProfileSchema.parse(req.body);

      const updated = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            id: string;
            institutional_id: string;
            full_name: string;
            email: string;
            phone: string | null;
            department: string | null;
            status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
            created_at: string;
          }>(
            `UPDATE users
             SET full_name = COALESCE($1, full_name),
                 phone = CASE WHEN $2::boolean THEN $3 ELSE phone END,
                 department = CASE WHEN $4::boolean THEN $5 ELSE department END,
                 updated_at = NOW()
             WHERE id = $6
             RETURNING id, institutional_id, full_name, email, phone, department, status, created_at::text`,
            [
              body.fullName ?? null,
              body.phone !== undefined,
              body.phone ?? null,
              body.department !== undefined,
              body.department ?? null,
              user.id,
            ]
          );
          return r.rows[0]!;
        }
      );

      res.json({
        user: {
          ...user,
          fullName: updated.full_name,
          phone: updated.phone,
          department: updated.department,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
