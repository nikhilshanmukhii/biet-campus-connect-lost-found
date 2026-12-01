import { Router } from 'express';
import {
  createFoundReportSchema,
  createLostReportSchema,
  duplicateCheckSchema,
  updateFoundReportSchema,
  updateLostReportSchema,
} from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { generateNextRef } from '../utils/refs.js';

export function createReportsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  // Non-blocking duplicate detection (pg_trgm similarity + category + location + date)
  router.post('/check-duplicates', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = duplicateCheckSchema.parse(req.body);

      const matches = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          if (body.type === 'LOST') {
            const resLost = await tx.query<{
              id: string;
              report_ref: string;
              item_name: string;
              category_name: string;
              location_name: string;
              event_at: string;
              similarity_score: number;
              status: string;
            }>(
              `SELECT lr.id, lr.report_ref, lr.item_name,
                      c.name AS category_name, cl.name AS location_name,
                      lr.lost_at::text AS event_at,
                      ROUND((
                        similarity(LOWER(lr.item_name), LOWER($1)) * 0.65
                        + CASE WHEN lr.category_id = $2 THEN 0.20 ELSE 0 END
                        + CASE WHEN lr.last_seen_location_id = $3 THEN 0.15 ELSE 0 END
                      )::numeric, 3)::float8 AS similarity_score,
                      lr.report_status AS status
               FROM lost_reports lr
               JOIN categories c ON c.id = lr.category_id
               JOIN campus_locations cl ON cl.id = lr.last_seen_location_id
               WHERE lr.report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')
                 AND (
                   similarity(LOWER(lr.item_name), LOWER($1)) >= 0.28
                   OR (lr.category_id = $2 AND lr.last_seen_location_id = $3)
                 )
               ORDER BY similarity_score DESC, lr.created_at DESC
               LIMIT 5`,
              [body.itemName, body.categoryId, body.locationId]
            );
            return resLost.rows;
          }

          const resFound = await tx.query<{
            id: string;
            report_ref: string;
            item_name: string;
            category_name: string;
            location_name: string;
            event_at: string;
            similarity_score: number;
            status: string;
          }>(
            `SELECT fr.id, fr.report_ref, fr.item_name,
                    c.name AS category_name, cl.name AS location_name,
                    fr.found_at::text AS event_at,
                    ROUND((
                      similarity(LOWER(fr.item_name), LOWER($1)) * 0.65
                      + CASE WHEN fr.category_id = $2 THEN 0.20 ELSE 0 END
                      + CASE WHEN fr.found_location_id = $3 THEN 0.15 ELSE 0 END
                    )::numeric, 3)::float8 AS similarity_score,
                    COALESCE(i.custody_status, fr.report_status) AS status
             FROM found_reports fr
             LEFT JOIN items i ON i.found_report_id = fr.id
             JOIN categories c ON c.id = fr.category_id
             JOIN campus_locations cl ON cl.id = fr.found_location_id
             WHERE fr.report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')
               AND (
                 similarity(LOWER(fr.item_name), LOWER($1)) >= 0.28
                 OR (fr.category_id = $2 AND fr.found_location_id = $3)
               )
             ORDER BY similarity_score DESC, fr.created_at DESC
             LIMIT 5`,
            [body.itemName, body.categoryId, body.locationId]
          );
          return resFound.rows;
        }
      );

      res.json({
        matches: matches.map((m) => ({
          id: m.id,
          reportRef: m.report_ref,
          itemName: m.item_name,
          categoryName: m.category_name,
          locationName: m.location_name,
          eventAt: m.event_at,
          similarityScore: Number(m.similarity_score),
          status: m.status,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Submit Lost Report
  router.post('/lost', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = createLostReportSchema.parse(req.body);

      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const reportRef = await generateNextRef(tx, 'LST');

          if (body.photoFileId) {
            const fileRes = await tx.query<{ id: string; owner_user_id: string }>(
              `SELECT id, owner_user_id FROM evidence_files WHERE id = $1`,
              [body.photoFileId]
            );
            const f = fileRes.rows[0];
            if (!f || f.owner_user_id !== user.id) {
              throw new HttpError(400, 'Invalid photoFileId');
            }
          }

          const reportStatus = body.duplicateOfReportId ? 'MATCHED_LINKED' : 'OPEN';

          const insertRes = await tx.query<{
            id: string;
            report_ref: string;
            item_name: string;
            category_id: number;
            description: string;
            distinctive_details: string | null;
            last_seen_location_id: number;
            lost_at: string;
            photo_file_id: string | null;
            report_status: string;
            duplicate_of_report_id: string | null;
            created_at: string;
          }>(
            `INSERT INTO lost_reports (
               report_ref, reporter_id, item_name, category_id, description,
               distinctive_details, last_seen_location_id, lost_at,
               photo_file_id, report_status, duplicate_of_report_id
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10, $11)
             RETURNING id, report_ref, item_name, category_id, description,
                       distinctive_details, last_seen_location_id, lost_at::text,
                       photo_file_id, report_status, duplicate_of_report_id, created_at::text`,
            [
              reportRef,
              user.id,
              body.itemName,
              body.categoryId,
              body.description,
              body.distinctiveDetails ?? null,
              body.lastSeenLocationId,
              body.lostAt,
              body.photoFileId ?? null,
              reportStatus,
              body.duplicateOfReportId ?? null,
            ]
          );

          const report = insertRes.rows[0]!;
          if (body.photoFileId) {
            await tx.query(
              `UPDATE evidence_files SET entity_type = 'LOST_REPORT', entity_id = $1 WHERE id = $2`,
              [report.id, body.photoFileId]
            );
          }

          return report;
        }
      );

      res.status(201).json({
        report: {
          id: created.id,
          reportRef: created.report_ref,
          itemName: created.item_name,
          categoryId: created.category_id,
          description: created.description,
          distinctiveDetails: created.distinctive_details,
          lastSeenLocationId: created.last_seen_location_id,
          lostAt: created.lost_at,
          photoUrl: created.photo_file_id
            ? `/api/v1/files/${created.photo_file_id}/public`
            : null,
          reportStatus: created.report_status,
          duplicateOfReportId: created.duplicate_of_report_id,
          createdAt: created.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Submit Found Report (ALWAYS creates item with custody_status = 'AWAITING_DEPOSIT')
  router.post('/found', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = createFoundReportSchema.parse(req.body);

      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const reportRef = await generateNextRef(tx, 'FND');

          if (body.photoFileId) {
            const fileRes = await tx.query<{ id: string; owner_user_id: string }>(
              `SELECT id, owner_user_id FROM evidence_files WHERE id = $1`,
              [body.photoFileId]
            );
            const f = fileRes.rows[0];
            if (!f || f.owner_user_id !== user.id) {
              throw new HttpError(400, 'Invalid photoFileId');
            }
          }

          const reportStatus = body.duplicateOfReportId ? 'MATCHED_LINKED' : 'OPEN';

          const foundRes = await tx.query<{
            id: string;
            report_ref: string;
            item_name: string;
            category_id: number;
            description: string;
            found_location_id: number;
            found_at: string;
            photo_file_id: string | null;
            report_status: string;
            duplicate_of_report_id: string | null;
            created_at: string;
          }>(
            `INSERT INTO found_reports (
               report_ref, finder_id, item_name, category_id, description,
               found_location_id, found_at, photo_file_id, report_status, duplicate_of_report_id
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9, $10)
             RETURNING id, report_ref, item_name, category_id, description,
                       found_location_id, found_at::text, photo_file_id,
                       report_status, duplicate_of_report_id, created_at::text`,
            [
              reportRef,
              user.id,
              body.itemName,
              body.categoryId,
              body.description,
              body.foundLocationId,
              body.foundAt,
              body.photoFileId ?? null,
              reportStatus,
              body.duplicateOfReportId ?? null,
            ]
          );

          const foundReport = foundRes.rows[0]!;

          // Hard invariant: Online found report ALWAYS starts as AWAITING_DEPOSIT
          const itemRes = await tx.query<{
            id: string;
            custody_status: string;
            registration_source: string;
            is_public_listed: boolean;
            created_at: string;
          }>(
            `INSERT INTO items (
               found_report_id, registration_source, item_name, category_id,
               public_description, public_photo_file_id, found_location_id,
               custody_status, is_public_listed
             )
             VALUES ($1, 'ONLINE_FOUND_REPORT', $2, $3, $4, $5, $6, 'AWAITING_DEPOSIT', TRUE)
             RETURNING id, custody_status, registration_source, is_public_listed, created_at::text`,
            [
              foundReport.id,
              body.itemName,
              body.categoryId,
              body.description,
              body.photoFileId ?? null,
              body.foundLocationId,
            ]
          );

          const item = itemRes.rows[0]!;

          if (body.photoFileId) {
            await tx.query(
              `UPDATE evidence_files SET entity_type = 'FOUND_REPORT', entity_id = $1 WHERE id = $2`,
              [foundReport.id, body.photoFileId]
            );
          }

          await tx.query(
            `INSERT INTO custody_history (
               item_id, event_type, from_status, to_status, actor_user_id, notes
             )
             VALUES ($1, 'ONLINE_FOUND_REPORT_CREATED', NULL, 'AWAITING_DEPOSIT', $2, $3)`,
            [
              item.id,
              user.id,
              `Online found report ${foundReport.report_ref} submitted; awaiting physical deposit at BIET Admin Office.`,
            ]
          );

          return { foundReport, item };
        }
      );

      res.status(201).json({
        foundReport: {
          id: created.foundReport.id,
          reportRef: created.foundReport.report_ref,
          itemName: created.foundReport.item_name,
          categoryId: created.foundReport.category_id,
          description: created.foundReport.description,
          foundLocationId: created.foundReport.found_location_id,
          foundAt: created.foundReport.found_at,
          photoUrl: created.foundReport.photo_file_id
            ? `/api/v1/files/${created.foundReport.photo_file_id}/public`
            : null,
          reportStatus: created.foundReport.report_status,
          createdAt: created.foundReport.created_at,
        },
        item: {
          id: created.item.id,
          custodyStatus: created.item.custody_status,
          registrationSource: created.item.registration_source,
          isPublicListed: created.item.is_public_listed,
          createdAt: created.item.created_at,
        },
        depositBanner: {
          reference: created.foundReport.report_ref,
          location: 'BIET Administrative Office — Lost & Found Desk (Main Block Ground Floor)',
          instruction:
            'Please deposit the physical item at the BIET Admin Office within 24 hours and quote your Reference Number so the Administrator can confirm physical receipt.',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Get current user's lost & found reports
  router.get('/my', async (req, res, next) => {
    try {
      const user = req.user!;
      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const [lostRes, foundRes] = await Promise.all([
            tx.query<{
              id: string;
              report_ref: string;
              item_name: string;
              category_id: number;
              category_name: string;
              description: string;
              distinctive_details: string | null;
              last_seen_location_id: number;
              location_name: string;
              lost_at: string;
              photo_file_id: string | null;
              report_status: string;
              duplicate_of_report_id: string | null;
              created_at: string;
            }>(
              `SELECT lr.id, lr.report_ref, lr.item_name, lr.category_id, c.name AS category_name,
                      lr.description, lr.distinctive_details, lr.last_seen_location_id,
                      cl.name AS location_name, lr.lost_at::text, lr.photo_file_id,
                      lr.report_status, lr.duplicate_of_report_id, lr.created_at::text
               FROM lost_reports lr
               JOIN categories c ON c.id = lr.category_id
               JOIN campus_locations cl ON cl.id = lr.last_seen_location_id
               WHERE lr.reporter_id = $1
               ORDER BY lr.created_at DESC`,
              [user.id]
            ),
            tx.query<{
              id: string;
              report_ref: string;
              item_name: string;
              category_id: number;
              category_name: string;
              description: string;
              found_location_id: number;
              location_name: string;
              found_at: string;
              photo_file_id: string | null;
              report_status: string;
              item_id: string;
              physical_item_id: string | null;
              custody_status: string;
              received_at: string | null;
              created_at: string;
            }>(
              `SELECT fr.id, fr.report_ref, fr.item_name, fr.category_id, c.name AS category_name,
                      fr.description, fr.found_location_id, cl.name AS location_name,
                      fr.found_at::text, fr.photo_file_id, fr.report_status,
                      i.id AS item_id, i.physical_item_id, i.custody_status,
                      pr.received_at::text, fr.created_at::text
               FROM found_reports fr
               JOIN categories c ON c.id = fr.category_id
               JOIN campus_locations cl ON cl.id = fr.found_location_id
               LEFT JOIN items i ON i.found_report_id = fr.id
               LEFT JOIN physical_receipts pr ON pr.item_id = i.id
               WHERE fr.finder_id = $1
               ORDER BY fr.created_at DESC`,
              [user.id]
            ),
          ]);

          return {
            lostReports: lostRes.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              description: r.description,
              distinctiveDetails: r.distinctive_details,
              lastSeenLocationId: r.last_seen_location_id,
              lastSeenLocationName: r.location_name,
              lostAt: r.lost_at,
              photoUrl: r.photo_file_id
                ? `/api/v1/files/${r.photo_file_id}/public`
                : null,
              reportStatus: r.report_status,
              duplicateOfReportId: r.duplicate_of_report_id,
              createdAt: r.created_at,
            })),
            foundReports: foundRes.rows.map((r) => ({
              id: r.id,
              reportRef: r.report_ref,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              description: r.description,
              foundLocationId: r.found_location_id,
              foundLocationName: r.location_name,
              foundAt: r.found_at,
              photoUrl: r.photo_file_id
                ? `/api/v1/files/${r.photo_file_id}/public`
                : null,
              reportStatus: r.report_status,
              itemId: r.item_id,
              physicalItemId: r.physical_item_id,
              custodyStatus: r.custody_status,
              receivedAt: r.received_at,
              isReceiptLocked: Boolean(r.received_at || r.custody_status !== 'AWAITING_DEPOSIT'),
              createdAt: r.created_at,
            })),
          };
        }
      );

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // Edit own lost report while OPEN/FLAGGED/MATCHED_LINKED
  router.patch('/lost/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = updateLostReportSchema.parse(req.body);
      const reportId = req.params.id;

      const updated = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const existing = await tx.query<{
            id: string;
            reporter_id: string;
            report_status: string;
          }>(
            `SELECT id, reporter_id, report_status FROM lost_reports WHERE id = $1`,
            [reportId]
          );
          const row = existing.rows[0];
          if (!row) throw new HttpError(404, 'Lost report not found');
          if (row.reporter_id !== user.id) {
            throw new HttpError(403, 'You can only edit your own lost reports');
          }
          if (!['OPEN', 'FLAGGED', 'MATCHED_LINKED'].includes(row.report_status)) {
            throw new HttpError(409, 'Closed or withdrawn reports cannot be edited');
          }

          const upd = await tx.query<{ id: string; report_ref: string; item_name: string }>(
            `UPDATE lost_reports
             SET item_name = COALESCE($1, item_name),
                 category_id = COALESCE($2, category_id),
                 description = COALESCE($3, description),
                 distinctive_details = CASE WHEN $4::boolean THEN $5 ELSE distinctive_details END,
                 last_seen_location_id = COALESCE($6, last_seen_location_id),
                 lost_at = COALESCE($7::timestamptz, lost_at),
                 updated_at = NOW()
             WHERE id = $8
             RETURNING id, report_ref, item_name`,
            [
              body.itemName ?? null,
              body.categoryId ?? null,
              body.description ?? null,
              body.distinctiveDetails !== undefined,
              body.distinctiveDetails ?? null,
              body.lastSeenLocationId ?? null,
              body.lostAt ?? null,
              reportId,
            ]
          );
          return upd.rows[0]!;
        }
      );

      res.json({ report: updated });
    } catch (err) {
      next(err);
    }
  });

  // Withdraw own lost report
  router.post('/lost/:id/withdraw', async (req, res, next) => {
    try {
      const user = req.user!;
      const reportId = req.params.id;

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const existing = await tx.query<{
            id: string;
            reporter_id: string;
            report_status: string;
          }>(
            `SELECT id, reporter_id, report_status FROM lost_reports WHERE id = $1`,
            [reportId]
          );
          const row = existing.rows[0];
          if (!row) throw new HttpError(404, 'Lost report not found');
          if (row.reporter_id !== user.id) {
            throw new HttpError(403, 'You can only withdraw your own lost reports');
          }
          if (row.report_status === 'WITHDRAWN' || row.report_status === 'CLOSED') {
            throw new HttpError(409, 'Report is already closed or withdrawn');
          }

          await tx.query(
            `UPDATE lost_reports SET report_status = 'WITHDRAWN', updated_at = NOW() WHERE id = $1`,
            [reportId]
          );
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Edit own found report ONLY while AWAITING_DEPOSIT
  router.patch('/found/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = updateFoundReportSchema.parse(req.body);
      const reportId = req.params.id;

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const existing = await tx.query<{
            id: string;
            finder_id: string;
            report_status: string;
            item_id: string;
            custody_status: string;
          }>(
            `SELECT fr.id, fr.finder_id, fr.report_status, i.id AS item_id, i.custody_status
             FROM found_reports fr
             JOIN items i ON i.found_report_id = fr.id
             WHERE fr.id = $1`,
            [reportId]
          );
          const row = existing.rows[0];
          if (!row) throw new HttpError(404, 'Found report not found');
          if (row.finder_id !== user.id) {
            throw new HttpError(403, 'You can only edit your own found reports');
          }
          if (row.custody_status !== 'AWAITING_DEPOSIT') {
            throw new HttpError(
              409,
              'Physical receipt has already been confirmed by BIET Admin; this record is locked read-only.'
            );
          }

          await tx.query(
            `UPDATE found_reports
             SET item_name = COALESCE($1, item_name),
                 category_id = COALESCE($2, category_id),
                 description = COALESCE($3, description),
                 found_location_id = COALESCE($4, found_location_id),
                 found_at = COALESCE($5::timestamptz, found_at),
                 updated_at = NOW()
             WHERE id = $6`,
            [
              body.itemName ?? null,
              body.categoryId ?? null,
              body.description ?? null,
              body.foundLocationId ?? null,
              body.foundAt ?? null,
              reportId,
            ]
          );

          await tx.query(
            `UPDATE items
             SET item_name = COALESCE($1, item_name),
                 category_id = COALESCE($2, category_id),
                 public_description = COALESCE($3, public_description),
                 found_location_id = COALESCE($4, found_location_id),
                 updated_at = NOW()
             WHERE id = $5`,
            [
              body.itemName ?? null,
              body.categoryId ?? null,
              body.description ?? null,
              body.foundLocationId ?? null,
              row.item_id,
            ]
          );
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Withdraw own found report ONLY while AWAITING_DEPOSIT
  router.post('/found/:id/withdraw', async (req, res, next) => {
    try {
      const user = req.user!;
      const reportId = req.params.id;

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const existing = await tx.query<{
            id: string;
            report_ref: string;
            finder_id: string;
            item_id: string;
            custody_status: string;
          }>(
            `SELECT fr.id, fr.report_ref, fr.finder_id, i.id AS item_id, i.custody_status
             FROM found_reports fr
             JOIN items i ON i.found_report_id = fr.id
             WHERE fr.id = $1`,
            [reportId]
          );
          const row = existing.rows[0];
          if (!row) throw new HttpError(404, 'Found report not found');
          if (row.finder_id !== user.id) {
            throw new HttpError(403, 'You can only withdraw your own found reports');
          }
          if (row.custody_status !== 'AWAITING_DEPOSIT') {
            throw new HttpError(
              409,
              'Cannot withdraw a found report after physical receipt by BIET Admin.'
            );
          }

          await tx.query(
            `UPDATE found_reports SET report_status = 'WITHDRAWN', updated_at = NOW() WHERE id = $1`,
            [reportId]
          );
          await tx.query(
            `UPDATE items SET custody_status = 'CANCELLED_NOT_DEPOSITED', is_public_listed = FALSE, updated_at = NOW() WHERE id = $1`,
            [row.item_id]
          );
          await tx.query(
            `INSERT INTO custody_history (item_id, event_type, from_status, to_status, actor_user_id, notes)
             VALUES ($1, 'FOUND_REPORT_WITHDRAWN', 'AWAITING_DEPOSIT', 'CANCELLED_NOT_DEPOSITED', $2, $3)`,
            [row.item_id, user.id, `Finder withdrew ${row.report_ref} prior to physical deposit.`]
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
