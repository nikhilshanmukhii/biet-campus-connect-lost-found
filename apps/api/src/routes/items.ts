import { Router } from 'express';
import { browseQuerySchema } from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';

export function createItemsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  // Student & Staff Dashboard summary
  router.get('/dashboard/student', async (req, res, next) => {
    try {
      const user = req.user!;
      const summary = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const [recentItems, recentLost, myLost, myFound, myClaims, unreadRes, recentNotifs] =
            await Promise.all([
              tx.query<{
                id: string;
                physical_item_id: string | null;
                found_report_ref: string | null;
                registration_source: string;
                item_name: string;
                category_id: number;
                category_name: string;
                public_description: string;
                public_photo_file_id: string | null;
                found_location_id: number | null;
                found_location_name: string | null;
                custody_status: string;
                created_at: string;
              }>(
                `SELECT i.id, i.physical_item_id, fr.report_ref AS found_report_ref,
                        i.registration_source, i.item_name, i.category_id, c.name AS category_name,
                        i.public_description, i.public_photo_file_id, i.found_location_id,
                        cl.name AS found_location_name, i.custody_status, i.created_at::text
                 FROM items i
                 JOIN categories c ON c.id = i.category_id
                 LEFT JOIN campus_locations cl ON cl.id = i.found_location_id
                 LEFT JOIN found_reports fr ON fr.id = i.found_report_id
                 WHERE i.is_public_listed = TRUE
                   AND i.custody_status NOT IN ('CANCELLED_NOT_DEPOSITED', 'ARCHIVED')
                 ORDER BY i.created_at DESC
                 LIMIT 5`
              ),
              tx.query<{
                id: string;
                report_ref: string;
                item_name: string;
                category_id: number;
                category_name: string;
                description: string;
                last_seen_location_id: number;
                location_name: string;
                lost_at: string;
                report_status: string;
                created_at: string;
              }>(
                `SELECT lr.id, lr.report_ref, lr.item_name, lr.category_id, c.name AS category_name,
                        lr.description, lr.last_seen_location_id, cl.name AS location_name,
                        lr.lost_at::text, lr.report_status, lr.created_at::text
                 FROM lost_reports lr
                 JOIN categories c ON c.id = lr.category_id
                 JOIN campus_locations cl ON cl.id = lr.last_seen_location_id
                 WHERE lr.report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')
                 ORDER BY lr.created_at DESC
                 LIMIT 5`
              ),
              tx.query<{
                id: string;
                report_ref: string;
                item_name: string;
                report_status: string;
                created_at: string;
              }>(
                `SELECT id, report_ref, item_name, report_status, created_at::text
                 FROM lost_reports
                 WHERE reporter_id = $1 AND report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')
                 ORDER BY created_at DESC LIMIT 5`,
                [user.id]
              ),
              tx.query<{
                id: string;
                report_ref: string;
                item_name: string;
                custody_status: string;
                created_at: string;
              }>(
                `SELECT fr.id, fr.report_ref, fr.item_name, i.custody_status, fr.created_at::text
                 FROM found_reports fr
                 JOIN items i ON i.found_report_id = fr.id
                 WHERE fr.finder_id = $1 AND fr.report_status != 'WITHDRAWN'
                 ORDER BY fr.created_at DESC LIMIT 5`,
                [user.id]
              ),
              tx.query<{
                id: string;
                claim_ref: string;
                item_id: string;
                item_name: string;
                claim_status: string;
                custody_status: string;
                created_at: string;
              }>(
                `SELECT c.id, c.claim_ref, c.item_id, i.item_name, c.claim_status, i.custody_status, c.created_at::text
                 FROM claims c
                 JOIN items i ON i.id = c.item_id
                 WHERE c.claimant_id = $1
                   AND c.claim_status NOT IN ('REJECTED', 'WITHDRAWN', 'COMPLETED_RETURNED')
                 ORDER BY c.created_at DESC LIMIT 5`,
                [user.id]
              ),
              tx.query<{ count: string }>(
                `SELECT COUNT(*)::text AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
                [user.id]
              ),
              tx.query<{
                id: string;
                title: string;
                body: string;
                is_read: boolean;
                created_at: string;
              }>(
                `SELECT id, title, body, is_read, created_at::text
                 FROM notifications WHERE user_id = $1
                 ORDER BY created_at DESC LIMIT 5`,
                [user.id]
              ),
            ]);

          return {
            recentFoundItems: recentItems.rows.map((i) => ({
              id: i.id,
              physicalItemId: i.physical_item_id,
              foundReportRef: i.found_report_ref,
              registrationSource: i.registration_source,
              itemName: i.item_name,
              categoryId: i.category_id,
              categoryName: i.category_name,
              publicDescription: i.public_description,
              publicPhotoUrl: i.public_photo_file_id
                ? `/api/v1/files/${i.public_photo_file_id}/public`
                : null,
              foundLocationId: i.found_location_id,
              foundLocationName: i.found_location_name,
              custodyStatus: i.custody_status,
              createdAt: i.created_at,
            })),
            recentLostReports: recentLost.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              description: r.description,
              lastSeenLocationId: r.last_seen_location_id,
              lastSeenLocationName: r.location_name,
              lostAt: r.lost_at,
              reportStatus: r.report_status,
              createdAt: r.created_at,
            })),
            myActiveLostReports: myLost.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              reportStatus: r.report_status,
              createdAt: r.created_at,
            })),
            myActiveFoundReports: myFound.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              custodyStatus: r.custody_status,
              createdAt: r.created_at,
            })),
            myPendingClaims: myClaims.rows.map((c) => ({
              id: c.id,
              claimRef: c.claim_ref,
              itemId: c.item_id,
              itemName: c.item_name,
              claimStatus: c.claim_status,
              custodyStatus: c.custody_status,
              createdAt: c.created_at,
            })),
            unreadNotificationsCount: Number(unreadRes.rows[0]?.count ?? 0),
            recentNotifications: recentNotifs.rows.map((n) => ({
              id: n.id,
              title: n.title,
              body: n.body,
              isRead: n.is_read,
              createdAt: n.created_at,
            })),
          };
        }
      );

      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  // Public-Safe Browse & Search (NEVER returns private_ownership_clues, private evidence, or reporter PII)
  router.get('/browse', async (req, res, next) => {
    try {
      const user = req.user!;
      const qParsed = browseQuerySchema.parse(req.query);

      const result = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          let foundItems: Record<string, unknown>[] = [];
          let lostReports: Record<string, unknown>[] = [];

          if (qParsed.type === 'ALL' || qParsed.type === 'FOUND') {
            const params: unknown[] = [];
            const where: string[] = [
              'i.is_public_listed = TRUE',
              `i.custody_status NOT IN ('CANCELLED_NOT_DEPOSITED', 'ARCHIVED')`,
            ];

            if (qParsed.categoryId) {
              params.push(qParsed.categoryId);
              where.push(`i.category_id = $${params.length}`);
            }
            if (qParsed.locationId) {
              params.push(qParsed.locationId);
              where.push(`i.found_location_id = $${params.length}`);
            }
            if (qParsed.custodyStatus) {
              params.push(qParsed.custodyStatus);
              where.push(`i.custody_status = $${params.length}`);
            }
            if (qParsed.fromDate) {
              params.push(qParsed.fromDate);
              where.push(`i.created_at >= $${params.length}::timestamptz`);
            }
            if (qParsed.toDate) {
              params.push(qParsed.toDate);
              where.push(`i.created_at <= ($${params.length}::date + INTERVAL '1 day')`);
            }

            let rankSelect = '0::float8 AS relevance_score';
            let orderBy = 'i.created_at DESC';

            if (qParsed.q && qParsed.q.length > 0) {
              params.push(qParsed.q);
              const qIdx = params.length;
              where.push(
                `(i.item_name ILIKE '%' || $${qIdx} || '%' OR i.public_description ILIKE '%' || $${qIdx} || '%' OR similarity(LOWER(i.item_name), LOWER($${qIdx})) >= 0.2 OR to_tsvector('english', i.item_name || ' ' || i.public_description) @@ plainto_tsquery('english', $${qIdx}))`
              );
              rankSelect = `(similarity(LOWER(i.item_name), LOWER($${qIdx})) + ts_rank(to_tsvector('english', i.item_name || ' ' || i.public_description), plainto_tsquery('english', $${qIdx})))::float8 AS relevance_score`;
              if (qParsed.sort === 'relevance') {
                orderBy = 'relevance_score DESC, i.created_at DESC';
              }
            }

            const itemRows = await tx.query<{
              id: string;
              physical_item_id: string | null;
              found_report_id: string | null;
              found_report_ref: string | null;
              registration_source: string;
              item_name: string;
              category_id: number;
              category_name: string;
              public_description: string;
              public_photo_file_id: string | null;
              found_location_id: number | null;
              found_location_name: string | null;
              custody_status: string;
              is_public_listed: boolean;
              created_at: string;
              updated_at: string;
              relevance_score: number;
            }>(
              `SELECT i.id, i.physical_item_id, i.found_report_id, fr.report_ref AS found_report_ref,
                      i.registration_source, i.item_name, i.category_id, c.name AS category_name,
                      i.public_description, i.public_photo_file_id, i.found_location_id,
                      cl.name AS found_location_name, i.custody_status, i.is_public_listed,
                      i.created_at::text, i.updated_at::text, ${rankSelect}
               FROM items i
               JOIN categories c ON c.id = i.category_id
               LEFT JOIN campus_locations cl ON cl.id = i.found_location_id
               LEFT JOIN found_reports fr ON fr.id = i.found_report_id
               WHERE ${where.join(' AND ')}
               ORDER BY ${orderBy}
               LIMIT 100`,
              params
            );

            foundItems = itemRows.rows.map((i) => ({
              id: i.id,
              physicalItemId: i.physical_item_id,
              foundReportId: i.found_report_id,
              foundReportRef: i.found_report_ref,
              registrationSource: i.registration_source,
              itemName: i.item_name,
              categoryId: i.category_id,
              categoryName: i.category_name,
              publicDescription: i.public_description,
              publicPhotoUrl: i.public_photo_file_id
                ? `/api/v1/files/${i.public_photo_file_id}/public`
                : null,
              foundLocationId: i.found_location_id,
              foundLocationName: i.found_location_name,
              custodyStatus: i.custody_status,
              isPublicListed: i.is_public_listed,
              createdAt: i.created_at,
              updatedAt: i.updated_at,
            }));
          }

          if (qParsed.type === 'ALL' || qParsed.type === 'LOST') {
            const params: unknown[] = [];
            const where: string[] = [
              `lr.report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')`,
            ];

            if (qParsed.categoryId) {
              params.push(qParsed.categoryId);
              where.push(`lr.category_id = $${params.length}`);
            }
            if (qParsed.locationId) {
              params.push(qParsed.locationId);
              where.push(`lr.last_seen_location_id = $${params.length}`);
            }
            if (qParsed.reportStatus) {
              params.push(qParsed.reportStatus);
              where.push(`lr.report_status = $${params.length}`);
            }
            if (qParsed.fromDate) {
              params.push(qParsed.fromDate);
              where.push(`lr.lost_at >= $${params.length}::timestamptz`);
            }
            if (qParsed.toDate) {
              params.push(qParsed.toDate);
              where.push(`lr.lost_at <= ($${params.length}::date + INTERVAL '1 day')`);
            }

            let rankSelect = '0::float8 AS relevance_score';
            let orderBy = 'lr.created_at DESC';

            if (qParsed.q && qParsed.q.length > 0) {
              params.push(qParsed.q);
              const qIdx = params.length;
              where.push(
                `(lr.item_name ILIKE '%' || $${qIdx} || '%' OR lr.description ILIKE '%' || $${qIdx} || '%' OR similarity(LOWER(lr.item_name), LOWER($${qIdx})) >= 0.2 OR to_tsvector('english', lr.item_name || ' ' || lr.description) @@ plainto_tsquery('english', $${qIdx}))`
              );
              rankSelect = `(similarity(LOWER(lr.item_name), LOWER($${qIdx})) + ts_rank(to_tsvector('english', lr.item_name || ' ' || lr.description), plainto_tsquery('english', $${qIdx})))::float8 AS relevance_score`;
              if (qParsed.sort === 'relevance') {
                orderBy = 'relevance_score DESC, lr.created_at DESC';
              }
            }

            const lostRows = await tx.query<{
              id: string;
              report_ref: string;
              item_name: string;
              category_id: number;
              category_name: string;
              description: string;
              last_seen_location_id: number;
              location_name: string;
              lost_at: string;
              photo_file_id: string | null;
              report_status: string;
              created_at: string;
              relevance_score: number;
            }>(
              `SELECT lr.id, lr.report_ref, lr.item_name, lr.category_id, c.name AS category_name,
                      lr.description, lr.last_seen_location_id, cl.name AS location_name,
                      lr.lost_at::text, lr.photo_file_id, lr.report_status, lr.created_at::text,
                      ${rankSelect}
               FROM lost_reports lr
               JOIN categories c ON c.id = lr.category_id
               JOIN campus_locations cl ON cl.id = lr.last_seen_location_id
               WHERE ${where.join(' AND ')}
               ORDER BY ${orderBy}
               LIMIT 100`,
              params
            );

            lostReports = lostRows.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              description: r.description,
              distinctiveDetails: null, // omitted in public browse
              lastSeenLocationId: r.last_seen_location_id,
              lastSeenLocationName: r.location_name,
              lostAt: r.lost_at,
              photoUrl: r.photo_file_id
                ? `/api/v1/files/${r.photo_file_id}/public`
                : null,
              reportStatus: r.report_status,
              createdAt: r.created_at,
            }));
          }

          return { foundItems, lostReports };
        }
      );

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Public-Safe Item Detail
  router.get('/items/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = req.params.id;

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            physical_item_id: string | null;
            found_report_id: string | null;
            found_report_ref: string | null;
            found_at: string | null;
            registration_source: string;
            item_name: string;
            category_id: number;
            category_name: string;
            public_description: string;
            public_photo_file_id: string | null;
            found_location_id: number | null;
            found_location_name: string | null;
            custody_status: string;
            is_public_listed: boolean;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT i.id, i.physical_item_id, i.found_report_id, fr.report_ref AS found_report_ref,
                    fr.found_at::text, i.registration_source, i.item_name, i.category_id,
                    c.name AS category_name, i.public_description, i.public_photo_file_id,
                    i.found_location_id, cl.name AS found_location_name,
                    i.custody_status, i.is_public_listed, i.created_at::text, i.updated_at::text
             FROM items i
             JOIN categories c ON c.id = i.category_id
             LEFT JOIN campus_locations cl ON cl.id = i.found_location_id
             LEFT JOIN found_reports fr ON fr.id = i.found_report_id
             WHERE i.id = $1`,
            [itemId]
          );

          const item = itemRes.rows[0];
          if (!item) {
            throw new HttpError(404, 'Item not found');
          }

          const myClaimRes = await tx.query<{
            id: string;
            claim_ref: string;
            claim_status: string;
            created_at: string;
          }>(
            `SELECT id, claim_ref, claim_status, created_at::text
             FROM claims
             WHERE item_id = $1 AND claimant_id = $2
             ORDER BY created_at DESC
             LIMIT 1`,
            [itemId, user.id]
          );

          return {
            item: {
              id: item.id,
              physicalItemId: item.physical_item_id,
              foundReportId: item.found_report_id,
              foundReportRef: item.found_report_ref,
              foundAt: item.found_at,
              registrationSource: item.registration_source,
              itemName: item.item_name,
              categoryId: item.category_id,
              categoryName: item.category_name,
              publicDescription: item.public_description,
              publicPhotoUrl: item.public_photo_file_id
                ? `/api/v1/files/${item.public_photo_file_id}/public`
                : null,
              foundLocationId: item.found_location_id,
              foundLocationName: item.found_location_name,
              custodyStatus: item.custody_status,
              isPublicListed: item.is_public_listed,
              createdAt: item.created_at,
              updatedAt: item.updated_at,
            },
            myExistingClaim: myClaimRes.rows[0]
              ? {
                  id: myClaimRes.rows[0].id,
                  claimRef: myClaimRes.rows[0].claim_ref,
                  claimStatus: myClaimRes.rows[0].claim_status,
                  createdAt: myClaimRes.rows[0].created_at,
                }
              : null,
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
