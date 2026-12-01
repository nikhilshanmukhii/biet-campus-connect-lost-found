import { Router } from 'express';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';

export function createNotificationsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const user = req.user!;
      const rows = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            id: string;
            user_id: string;
            title: string;
            body: string;
            related_entity_type: string | null;
            related_entity_id: string | null;
            is_read: boolean;
            created_at: string;
          }>(
            `SELECT id, user_id, title, body, related_entity_type, related_entity_id,
                    is_read, created_at::text
             FROM notifications
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 100`,
            [user.id]
          );
          return r.rows;
        }
      );

      res.json({
        notifications: rows.map((n) => ({
          id: n.id,
          userId: n.user_id,
          title: n.title,
          body: n.body,
          relatedEntityType: n.related_entity_type,
          relatedEntityId: n.related_entity_id,
          isRead: n.is_read,
          createdAt: n.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/read', async (req, res, next) => {
    try {
      const user = req.user!;
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`,
            [req.params.id, user.id]
          );
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/read-all', async (req, res, next) => {
    try {
      const user = req.user!;
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`,
            [user.id]
          );
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
