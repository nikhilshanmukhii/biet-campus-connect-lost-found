import { Router } from 'express';
import { ADMIN_ROLES } from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';

export function createLookupsRouter(db: AppDatabase): Router {
  const router = Router();

  router.get('/', requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const isAdmin = ADMIN_ROLES.includes(user.roleCode);
      const includeInactive = isAdmin && req.query.includeInactive === 'true';

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const catSql = includeInactive
            ? 'SELECT id, name, is_active FROM categories ORDER BY id ASC'
            : 'SELECT id, name, is_active FROM categories WHERE is_active = TRUE ORDER BY id ASC';
          const locSql = includeInactive
            ? 'SELECT id, name, building_zone, is_active FROM campus_locations ORDER BY id ASC'
            : 'SELECT id, name, building_zone, is_active FROM campus_locations WHERE is_active = TRUE ORDER BY id ASC';

          const [cats, locs] = await Promise.all([
            tx.query<{ id: number; name: string; is_active: boolean }>(catSql),
            tx.query<{
              id: number;
              name: string;
              building_zone: string | null;
              is_active: boolean;
            }>(locSql),
          ]);

          let storageLocations: {
            id: number;
            code: string;
            description: string;
            isActive: boolean;
          }[] = [];

          let reminderConfigs: {
            id: number;
            name: string;
            daysUnclaimed: number;
            isActive: boolean;
            updatedBy: string | null;
            updatedAt: string;
          }[] = [];

          if (isAdmin) {
            const storSql = includeInactive
              ? 'SELECT id, code, description, is_active FROM storage_locations ORDER BY id ASC'
              : 'SELECT id, code, description, is_active FROM storage_locations WHERE is_active = TRUE ORDER BY id ASC';
            const remSql =
              'SELECT id, name, days_unclaimed, is_active, updated_by, updated_at::text FROM reminder_configurations ORDER BY days_unclaimed ASC';

            const [storRes, remRes] = await Promise.all([
              tx.query<{
                id: number;
                code: string;
                description: string;
                is_active: boolean;
              }>(storSql),
              tx.query<{
                id: number;
                name: string;
                days_unclaimed: number;
                is_active: boolean;
                updated_by: string | null;
                updated_at: string;
              }>(remSql),
            ]);

            storageLocations = storRes.rows.map((s) => ({
              id: s.id,
              code: s.code,
              description: s.description,
              isActive: s.is_active,
            }));

            reminderConfigs = remRes.rows.map((r) => ({
              id: r.id,
              name: r.name,
              daysUnclaimed: r.days_unclaimed,
              isActive: r.is_active,
              updatedBy: r.updated_by,
              updatedAt: r.updated_at,
            }));
          }

          return {
            categories: cats.rows.map((c) => ({
              id: c.id,
              name: c.name,
              isActive: c.is_active,
            })),
            campusLocations: locs.rows.map((l) => ({
              id: l.id,
              name: l.name,
              buildingZone: l.building_zone,
              isActive: l.is_active,
            })),
            storageLocations,
            reminderConfigs,
          };
        }
      );

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
