import { Router } from 'express';
import {
  campusLocationPayloadSchema,
  categoryPayloadSchema,
  confirmHandoverSchema,
  confirmPhysicalReceiptSchema,
  linkFoundReportSchema,
  manualItemRegistrationSchema,
  privateClueInputSchema,
  reminderConfigPayloadSchema,
  reviewClaimSchema,
  storageLocationPayloadSchema,
  storageMoveSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
} from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAdmin, requireSystemOwner } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { runUnclaimedReminderJob } from '../services/reminders.js';
import { appendAdminAuditLog, extractValidIp } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/jwt.js';
import { generateAdminSummaryPdf } from '../utils/pdfReport.js';
import { generateNextRef } from '../utils/refs.js';

export function createAdminRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/health', (_req, res) => {
    res.json({ ok: true, scope: 'ADMIN' });
  });

  // 9 KPI cards + Recent Activity Feed
  router.get('/kpis', async (req, res, next) => {
    try {
      const user = req.user!;
      const payload = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const [itemStats, claimStats, lostStats, userStats, recentLogs] =
            await Promise.all([
              tx.query<{ custody_status: string; count: string }>(
                `SELECT custody_status, COUNT(*)::text AS count FROM items GROUP BY custody_status`
              ),
              tx.query<{ claim_status: string; count: string }>(
                `SELECT claim_status, COUNT(*)::text AS count FROM claims GROUP BY claim_status`
              ),
              tx.query<{ count: string }>(
                `SELECT COUNT(*)::text AS count FROM lost_reports WHERE report_status IN ('OPEN', 'FLAGGED', 'MATCHED_LINKED')`
              ),
              tx.query<{ count: string }>(
                `SELECT COUNT(*)::text AS count FROM users WHERE status = 'ACTIVE'`
              ),
              tx.query<{
                id: number;
                action_code: string;
                target_table: string;
                target_id: string;
                admin_name: string;
                created_at: string;
              }>(
                `SELECT a.id, a.action_code, a.target_table, a.target_id,
                        u.full_name AS admin_name, a.created_at::text
                 FROM admin_activity_logs a
                 JOIN users u ON u.id = a.admin_user_id
                 ORDER BY a.created_at DESC
                 LIMIT 12`
              ),
            ]);

          const itemMap = new Map(
            itemStats.rows.map((r) => [r.custody_status, Number(r.count)])
          );
          const claimMap = new Map(
            claimStats.rows.map((r) => [r.claim_status, Number(r.count)])
          );

          return {
            awaitingDeposit: itemMap.get('AWAITING_DEPOSIT') ?? 0,
            receivedByAdmin: itemMap.get('RECEIVED_BY_ADMIN') ?? 0,
            readyForCollection: itemMap.get('READY_FOR_COLLECTION') ?? 0,
            pendingClaims:
              (claimMap.get('CLAIM_SUBMITTED') ?? 0) +
              (claimMap.get('UNDER_REVIEW') ?? 0) +
              (claimMap.get('INFO_REQUESTED') ?? 0),
            verificationPending:
              (claimMap.get('VERIFICATION_PENDING') ?? 0) +
              (claimMap.get('VERIFIED_READY') ?? 0),
            returned: itemMap.get('RETURNED') ?? 0,
            unclaimedEscalated: itemMap.get('UNCLAIMED_ESCALATED') ?? 0,
            openLostReports: Number(lostStats.rows[0]?.count ?? 0),
            activeUsers: Number(userStats.rows[0]?.count ?? 0),
            recentActivity: recentLogs.rows.map((l) => ({
              id: l.id,
              actionCode: l.action_code,
              targetTable: l.target_table,
              targetId: l.target_id,
              adminName: l.admin_name,
              createdAt: l.created_at,
            })),
          };
        }
      );

      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  // Found Reports Queue (default AWAITING_DEPOSIT or all)
  router.get('/found-reports', async (req, res, next) => {
    try {
      const user = req.user!;
      const statusFilter =
        typeof req.query.custodyStatus === 'string' && req.query.custodyStatus
          ? req.query.custodyStatus
          : null;

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const params: unknown[] = [];
          let where = 'TRUE';
          if (statusFilter) {
            params.push(statusFilter);
            where = `i.custody_status = $1`;
          }

          const rows = await tx.query<{
            found_report_id: string;
            report_ref: string;
            item_id: string;
            physical_item_id: string | null;
            item_name: string;
            category_id: number;
            category_name: string;
            description: string;
            found_location_name: string;
            found_at: string;
            custody_status: string;
            report_status: string;
            finder_name: string;
            finder_institutional_id: string;
            finder_phone: string | null;
            storage_code: string | null;
            received_at: string | null;
            created_at: string;
          }>(
            `SELECT fr.id AS found_report_id, fr.report_ref, i.id AS item_id,
                    i.physical_item_id, i.item_name, i.category_id, c.name AS category_name,
                    fr.description, cl.name AS found_location_name, fr.found_at::text,
                    i.custody_status, fr.report_status,
                    u.full_name AS finder_name, u.institutional_id AS finder_institutional_id,
                    u.phone AS finder_phone, sl.code AS storage_code,
                    pr.received_at::text, fr.created_at::text
             FROM found_reports fr
             JOIN items i ON i.found_report_id = fr.id
             JOIN categories c ON c.id = i.category_id
             JOIN campus_locations cl ON cl.id = fr.found_location_id
             JOIN users u ON u.id = fr.finder_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             LEFT JOIN physical_receipts pr ON pr.item_id = i.id
             WHERE ${where}
             ORDER BY (i.custody_status = 'AWAITING_DEPOSIT') DESC, fr.created_at DESC`,
            params
          );

          const suggestedPhysicalId = await generateNextRef(tx, 'PHY');

          return {
            suggestedPhysicalId,
            foundReports: rows.rows.map((r) => ({
              foundReportId: r.found_report_id,
              reportRef: r.report_ref,
              itemId: r.item_id,
              physicalItemId: r.physical_item_id,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              description: r.description,
              foundLocationName: r.found_location_name,
              foundAt: r.found_at,
              custodyStatus: r.custody_status,
              reportStatus: r.report_status,
              finderName: r.finder_name,
              finderInstitutionalId: r.finder_institutional_id,
              finderPhone: r.finder_phone,
              storageCode: r.storage_code,
              receivedAt: r.received_at,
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

  // Confirm Physical Receipt of an Online Found Report item
  router.post('/items/:id/confirm-receipt', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);
      const body = confirmPhysicalReceiptSchema.parse(req.body);

      const updated = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            custody_status: string;
            found_report_id: string | null;
            finder_id: string | null;
            report_ref: string | null;
            item_name: string;
          }>(
            `SELECT i.id, i.custody_status, i.found_report_id, fr.finder_id, fr.report_ref, i.item_name
             FROM items i
             LEFT JOIN found_reports fr ON fr.id = i.found_report_id
             WHERE i.id = $1`,
            [itemId]
          );
          const item = itemRes.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');
          if (item.custody_status !== 'AWAITING_DEPOSIT') {
            throw new HttpError(
              409,
              `Cannot confirm receipt: current custody status is ${item.custody_status}`
            );
          }

          const receivedAt = body.receivedAt
            ? new Date(body.receivedAt).toISOString()
            : new Date().toISOString();

          await tx.query(
            `UPDATE items
             SET custody_status = 'RECEIVED_BY_ADMIN',
                 physical_item_id = $1,
                 storage_location_id = $2,
                 updated_at = NOW()
             WHERE id = $3`,
            [body.physicalItemId, body.storageLocationId, itemId]
          );

          await tx.query(
            `INSERT INTO physical_receipts (
               item_id, received_by_admin_id, received_at, initial_storage_location_id,
               depositor_name, depositor_contact, internal_notes
             )
             VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7)`,
            [
              itemId,
              user.id,
              receivedAt,
              body.storageLocationId,
              body.depositorName ?? null,
              body.depositorContact ?? null,
              body.internalNotes ?? null,
            ]
          );

          for (const clue of body.privateClues) {
            await tx.query(
              `INSERT INTO private_ownership_clues (item_id, clue_label, clue_detail, created_by)
               VALUES ($1, $2, $3, $4)`,
              [itemId, clue.clueLabel, clue.clueDetail, user.id]
            );
          }

          await tx.query(
            `INSERT INTO custody_history (
               item_id, event_type, from_status, to_status, storage_location_id,
               actor_user_id, notes
             )
             VALUES ($1, 'PHYSICAL_RECEIPT_CONFIRMED', 'AWAITING_DEPOSIT', 'RECEIVED_BY_ADMIN', $2, $3, $4)`,
            [
              itemId,
              body.storageLocationId,
              user.id,
              `Physical item ${body.physicalItemId} received at BIET Admin Desk.${body.internalNotes ? ` Notes: ${body.internalNotes}` : ''}`,
            ]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CONFIRM_PHYSICAL_RECEIPT',
            targetTable: 'items',
            targetId: itemId,
            beforeState: { custody_status: 'AWAITING_DEPOSIT', physical_item_id: null },
            afterState: {
              custody_status: 'RECEIVED_BY_ADMIN',
              physical_item_id: body.physicalItemId,
              storage_location_id: body.storageLocationId,
            },
            ipAddress: extractValidIp(req),
          });

          if (item.finder_id) {
            await tx.query(
              `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
               VALUES ($1, $2, $3, 'ITEM', $4)`,
              [
                item.finder_id,
                'Physical Deposit Confirmed',
                `Thank you! BIET Admin Office confirmed physical receipt of "${item.item_name}" (${item.report_ref ?? ''}) under Physical ID ${body.physicalItemId}.`,
                itemId,
              ]
            );
          }

          return {
            itemId,
            physicalItemId: body.physicalItemId,
            custodyStatus: 'RECEIVED_BY_ADMIN',
            receivedAt,
          };
        }
      );

      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Cancel Not Deposited
  router.post('/items/:id/cancel-not-deposited', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);
      const notes =
        typeof req.body?.notes === 'string' && req.body.notes.trim()
          ? req.body.notes.trim()
          : 'Item was never physically deposited at BIET Admin Office.';

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            custody_status: string;
            found_report_id: string | null;
          }>(
            `SELECT id, custody_status, found_report_id FROM items WHERE id = $1`,
            [itemId]
          );
          const item = itemRes.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');
          if (item.custody_status !== 'AWAITING_DEPOSIT') {
            throw new HttpError(409, 'Only AWAITING_DEPOSIT items can be marked not deposited');
          }

          await tx.query(
            `UPDATE items SET custody_status = 'CANCELLED_NOT_DEPOSITED', is_public_listed = FALSE, updated_at = NOW() WHERE id = $1`,
            [itemId]
          );
          if (item.found_report_id) {
            await tx.query(
              `UPDATE found_reports SET report_status = 'CLOSED', updated_at = NOW() WHERE id = $1`,
              [item.found_report_id]
            );
          }

          await tx.query(
            `INSERT INTO custody_history (item_id, event_type, from_status, to_status, actor_user_id, notes)
             VALUES ($1, 'CANCELLED_NOT_DEPOSITED', 'AWAITING_DEPOSIT', 'CANCELLED_NOT_DEPOSITED', $2, $3)`,
            [itemId, user.id, notes]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CANCEL_NOT_DEPOSITED',
            targetTable: 'items',
            targetId: itemId,
            beforeState: { custody_status: 'AWAITING_DEPOSIT' },
            afterState: { custody_status: 'CANCELLED_NOT_DEPOSITED' },
            ipAddress: extractValidIp(req),
          });
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Admin Physical Inventory Search
  router.get('/items', async (req, res, next) => {
    try {
      const user = req.user!;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const custodyStatus =
        typeof req.query.custodyStatus === 'string'
          ? req.query.custodyStatus.trim()
          : '';
      const storageLocationId =
        typeof req.query.storageLocationId === 'string' &&
        req.query.storageLocationId
          ? Number(req.query.storageLocationId)
          : null;

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const where: string[] = ['TRUE'];
          const params: unknown[] = [];

          if (q) {
            params.push(q);
            const idx = params.length;
            where.push(
              `(i.item_name ILIKE '%' || $${idx} || '%' OR COALESCE(i.physical_item_id, '') ILIKE '%' || $${idx} || '%' OR COALESCE(fr.report_ref, '') ILIKE '%' || $${idx} || '%')`
            );
          }
          if (custodyStatus) {
            params.push(custodyStatus);
            where.push(`i.custody_status = $${params.length}`);
          }
          if (storageLocationId) {
            params.push(storageLocationId);
            where.push(`i.storage_location_id = $${params.length}`);
          }

          const rows = await tx.query<{
            id: string;
            physical_item_id: string | null;
            found_report_id: string | null;
            found_report_ref: string | null;
            registration_source: string;
            item_name: string;
            category_id: number;
            category_name: string;
            public_description: string;
            found_location_name: string | null;
            storage_location_id: number | null;
            storage_code: string | null;
            storage_description: string | null;
            custody_status: string;
            is_public_listed: boolean;
            received_at: string | null;
            clue_count: string;
            created_at: string;
          }>(
            `SELECT i.id, i.physical_item_id, i.found_report_id, fr.report_ref AS found_report_ref,
                    i.registration_source, i.item_name, i.category_id, c.name AS category_name,
                    i.public_description, cl.name AS found_location_name,
                    i.storage_location_id, sl.code AS storage_code, sl.description AS storage_description,
                    i.custody_status, i.is_public_listed, pr.received_at::text,
                    (SELECT COUNT(*)::text FROM private_ownership_clues poc WHERE poc.item_id = i.id) AS clue_count,
                    i.created_at::text
             FROM items i
             JOIN categories c ON c.id = i.category_id
             LEFT JOIN campus_locations cl ON cl.id = i.found_location_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             LEFT JOIN found_reports fr ON fr.id = i.found_report_id
             LEFT JOIN physical_receipts pr ON pr.item_id = i.id
             WHERE ${where.join(' AND ')}
             ORDER BY i.updated_at DESC
             LIMIT 150`,
            params
          );

          const suggestedPhysicalId = await generateNextRef(tx, 'PHY');

          return {
            suggestedPhysicalId,
            items: rows.rows.map((r) => ({
              id: r.id,
              physicalItemId: r.physical_item_id,
              foundReportId: r.found_report_id,
              foundReportRef: r.found_report_ref,
              registrationSource: r.registration_source,
              itemName: r.item_name,
              categoryId: r.category_id,
              categoryName: r.category_name,
              publicDescription: r.public_description,
              foundLocationName: r.found_location_name,
              storageLocationId: r.storage_location_id,
              storageCode: r.storage_code,
              storageDescription: r.storage_description,
              custodyStatus: r.custody_status,
              isPublicListed: r.is_public_listed,
              receivedAt: r.received_at,
              privateClueCount: Number(r.clue_count),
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

  // Manual Admin Item Registration (ADMIN_MANUAL, nullable found_report_id)
  router.post('/items/manual', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = manualItemRegistrationSchema.parse(req.body);

      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          if (body.publicPhotoFileId) {
            const fRes = await tx.query<{ id: string }>(
              `SELECT id FROM evidence_files WHERE id = $1`,
              [body.publicPhotoFileId]
            );
            if (!fRes.rows[0]) {
              throw new HttpError(400, 'Invalid publicPhotoFileId');
            }
          }

          if (body.foundReportId) {
            const frRes = await tx.query<{ id: string }>(
              `SELECT id FROM found_reports WHERE id = $1`,
              [body.foundReportId]
            );
            if (!frRes.rows[0]) {
              throw new HttpError(404, 'Referenced foundReportId does not exist');
            }
          }

          const itemRes = await tx.query<{
            id: string;
            physical_item_id: string;
            custody_status: string;
            registration_source: string;
            created_at: string;
          }>(
            `INSERT INTO items (
               physical_item_id, found_report_id, registration_source,
               item_name, category_id, public_description, public_photo_file_id,
               found_location_id, storage_location_id, custody_status, is_public_listed
             )
             VALUES ($1, $2, 'ADMIN_MANUAL', $3, $4, $5, $6, $7, $8, 'RECEIVED_BY_ADMIN', $9)
             RETURNING id, physical_item_id, custody_status, registration_source, created_at::text`,
            [
              body.physicalItemId,
              body.foundReportId ?? null,
              body.itemName,
              body.categoryId,
              body.publicDescription,
              body.publicPhotoFileId ?? null,
              body.foundLocationId ?? null,
              body.storageLocationId,
              body.isPublicListed,
            ]
          );
          const item = itemRes.rows[0]!;

          if (body.publicPhotoFileId) {
            await tx.query(
              `UPDATE evidence_files SET entity_type = 'ITEM', entity_id = $1 WHERE id = $2`,
              [item.id, body.publicPhotoFileId]
            );
          }

          await tx.query(
            `INSERT INTO physical_receipts (
               item_id, received_by_admin_id, initial_storage_location_id,
               depositor_name, depositor_contact, internal_notes
             )
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              item.id,
              user.id,
              body.storageLocationId,
              body.depositorName ?? null,
              body.depositorContact ?? null,
              body.internalNotes ?? 'Walk-in manual registration at BIET Admin Desk.',
            ]
          );

          for (const clue of body.privateClues) {
            await tx.query(
              `INSERT INTO private_ownership_clues (item_id, clue_label, clue_detail, created_by)
               VALUES ($1, $2, $3, $4)`,
              [item.id, clue.clueLabel, clue.clueDetail, user.id]
            );
          }

          await tx.query(
            `INSERT INTO custody_history (
               item_id, event_type, from_status, to_status, storage_location_id,
               actor_user_id, notes
             )
             VALUES ($1, 'MANUAL_ADMIN_REGISTRATION', NULL, 'RECEIVED_BY_ADMIN', $2, $3, $4)`,
            [
              item.id,
              body.storageLocationId,
              user.id,
              `Walk-in physical item registered manually as ${item.physical_item_id}.`,
            ]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'REGISTER_MANUAL_ITEM',
            targetTable: 'items',
            targetId: item.id,
            beforeState: null,
            afterState: {
              physical_item_id: item.physical_item_id,
              registration_source: 'ADMIN_MANUAL',
              storage_location_id: body.storageLocationId,
              custody_status: 'RECEIVED_BY_ADMIN',
            },
            ipAddress: extractValidIp(req),
          });

          return item;
        }
      );

      res.status(201).json({
        item: {
          id: created.id,
          physicalItemId: created.physical_item_id,
          custodyStatus: created.custody_status,
          registrationSource: created.registration_source,
          createdAt: created.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin Item Detail (Private clues, physical receipt, full chronological custody_history)
  router.get('/items/:id/detail', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);

      const detail = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            physical_item_id: string | null;
            found_report_id: string | null;
            found_report_ref: string | null;
            registration_source: string;
            item_name: string;
            category_name: string;
            public_description: string;
            public_photo_file_id: string | null;
            found_location_name: string | null;
            storage_location_id: number | null;
            storage_code: string | null;
            storage_description: string | null;
            custody_status: string;
            is_public_listed: boolean;
            created_at: string;
          }>(
            `SELECT i.id, i.physical_item_id, i.found_report_id, fr.report_ref AS found_report_ref,
                    i.registration_source, i.item_name, c.name AS category_name,
                    i.public_description, i.public_photo_file_id, cl.name AS found_location_name,
                    i.storage_location_id, sl.code AS storage_code, sl.description AS storage_description,
                    i.custody_status, i.is_public_listed, i.created_at::text
             FROM items i
             JOIN categories c ON c.id = i.category_id
             LEFT JOIN campus_locations cl ON cl.id = i.found_location_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             LEFT JOIN found_reports fr ON fr.id = i.found_report_id
             WHERE i.id = $1`,
            [itemId]
          );
          const item = itemRes.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');

          const [cluesRes, historyRes, receiptRes] = await Promise.all([
            tx.query<{
              id: string;
              item_id: string;
              clue_label: string;
              clue_detail: string;
              created_by: string;
              created_by_name: string;
              created_at: string;
            }>(
              `SELECT p.id, p.item_id, p.clue_label, p.clue_detail, p.created_by,
                      u.full_name AS created_by_name, p.created_at::text
               FROM private_ownership_clues p
               JOIN users u ON u.id = p.created_by
               WHERE p.item_id = $1
               ORDER BY p.created_at ASC`,
              [itemId]
            ),
            tx.query<{
              id: number;
              item_id: string;
              event_type: string;
              from_status: string | null;
              to_status: string | null;
              storage_location_id: number | null;
              storage_code: string | null;
              actor_user_id: string;
              actor_name: string;
              related_claim_id: string | null;
              notes: string | null;
              recorded_at: string;
            }>(
              `SELECT ch.id, ch.item_id, ch.event_type, ch.from_status, ch.to_status,
                      ch.storage_location_id, sl.code AS storage_code,
                      ch.actor_user_id, u.full_name AS actor_name,
                      ch.related_claim_id, ch.notes, ch.recorded_at::text
               FROM custody_history ch
               JOIN users u ON u.id = ch.actor_user_id
               LEFT JOIN storage_locations sl ON sl.id = ch.storage_location_id
               WHERE ch.item_id = $1
               ORDER BY ch.recorded_at ASC, ch.id ASC`,
              [itemId]
            ),
            tx.query<{
              id: string;
              received_at: string;
              received_by_name: string;
              depositor_name: string | null;
              depositor_contact: string | null;
              internal_notes: string | null;
            }>(
              `SELECT pr.id, pr.received_at::text, u.full_name AS received_by_name,
                      pr.depositor_name, pr.depositor_contact, pr.internal_notes
               FROM physical_receipts pr
               JOIN users u ON u.id = pr.received_by_admin_id
               WHERE pr.item_id = $1`,
              [itemId]
            ),
          ]);

          return {
            item: {
              id: item.id,
              physicalItemId: item.physical_item_id,
              foundReportId: item.found_report_id,
              foundReportRef: item.found_report_ref,
              registrationSource: item.registration_source,
              itemName: item.item_name,
              categoryName: item.category_name,
              publicDescription: item.public_description,
              publicPhotoUrl: item.public_photo_file_id
                ? `/api/v1/files/${item.public_photo_file_id}/public`
                : null,
              foundLocationName: item.found_location_name,
              storageLocationId: item.storage_location_id,
              storageCode: item.storage_code,
              storageDescription: item.storage_description,
              custodyStatus: item.custody_status,
              isPublicListed: item.is_public_listed,
              createdAt: item.created_at,
            },
            physicalReceipt: receiptRes.rows[0] ?? null,
            privateClues: cluesRes.rows.map((c) => ({
              id: c.id,
              itemId: c.item_id,
              clueLabel: c.clue_label,
              clueDetail: c.clue_detail,
              createdBy: c.created_by,
              createdByName: c.created_by_name,
              createdAt: c.created_at,
            })),
            custodyHistory: historyRes.rows.map((h) => ({
              id: h.id,
              itemId: h.item_id,
              eventType: h.event_type,
              fromStatus: h.from_status,
              toStatus: h.to_status,
              storageLocationId: h.storage_location_id,
              storageLocationCode: h.storage_code,
              actorUserId: h.actor_user_id,
              actorName: h.actor_name,
              relatedClaimId: h.related_claim_id,
              notes: h.notes,
              recordedAt: h.recorded_at,
            })),
          };
        }
      );

      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  // Move Storage Location (Appends custody_history & admin_activity_logs)
  router.patch('/items/:id/storage', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);
      const body = storageMoveSchema.parse(req.body);

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const existing = await tx.query<{
            id: string;
            storage_location_id: number | null;
            custody_status: string;
          }>(
            `SELECT id, storage_location_id, custody_status FROM items WHERE id = $1`,
            [itemId]
          );
          const item = existing.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');
          if (item.custody_status === 'AWAITING_DEPOSIT') {
            throw new HttpError(
              409,
              'Confirm physical receipt before assigning or moving storage bin'
            );
          }

          await tx.query(
            `UPDATE items SET storage_location_id = $1, updated_at = NOW() WHERE id = $2`,
            [body.storageLocationId, itemId]
          );

          await tx.query(
            `INSERT INTO custody_history (
               item_id, event_type, from_status, to_status, storage_location_id,
               actor_user_id, notes
             )
             VALUES ($1, 'STORAGE_LOCATION_MOVED', $2, $2, $3, $4, $5)`,
            [
              itemId,
              item.custody_status,
              body.storageLocationId,
              user.id,
              body.notes ?? 'Storage bin reassigned by administrator.',
            ]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'MOVE_STORAGE_LOCATION',
            targetTable: 'items',
            targetId: itemId,
            beforeState: { storage_location_id: item.storage_location_id },
            afterState: { storage_location_id: body.storageLocationId },
            ipAddress: extractValidIp(req),
          });
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Add Private Ownership Clue
  router.post('/items/:id/clues', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);
      const body = privateClueInputSchema.parse(req.body);

      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{ id: string }>(
            `SELECT id FROM items WHERE id = $1`,
            [itemId]
          );
          if (!itemRes.rows[0]) throw new HttpError(404, 'Item not found');

          const clueRes = await tx.query<{
            id: string;
            clue_label: string;
            clue_detail: string;
            created_at: string;
          }>(
            `INSERT INTO private_ownership_clues (item_id, clue_label, clue_detail, created_by)
             VALUES ($1, $2, $3, $4)
             RETURNING id, clue_label, clue_detail, created_at::text`,
            [itemId, body.clueLabel, body.clueDetail, user.id]
          );
          const clue = clueRes.rows[0]!;

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'ADD_PRIVATE_OWNERSHIP_CLUE',
            targetTable: 'private_ownership_clues',
            targetId: clue.id,
            afterState: { item_id: itemId, clue_label: clue.clue_label },
            ipAddress: extractValidIp(req),
          });

          return clue;
        }
      );

      res.status(201).json({
        clue: {
          id: created.id,
          itemId,
          clueLabel: created.clue_label,
          clueDetail: created.clue_detail,
          createdBy: user.id,
          createdByName: user.fullName,
          createdAt: created.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Optional later linking of a manually registered item to an online found report
  router.post('/items/:id/link-found-report', async (req, res, next) => {
    try {
      const user = req.user!;
      const itemId = String(req.params.id);
      const body = linkFoundReportSchema.parse(req.body);

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            found_report_id: string | null;
            custody_status: string;
          }>(
            `SELECT id, found_report_id, custody_status FROM items WHERE id = $1`,
            [itemId]
          );
          const item = itemRes.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');
          if (item.found_report_id) {
            throw new HttpError(409, 'Item is already linked to a found report');
          }

          const frRes = await tx.query<{ id: string; report_ref: string }>(
            `SELECT id, report_ref FROM found_reports WHERE id = $1`,
            [body.foundReportId]
          );
          const fr = frRes.rows[0];
          if (!fr) throw new HttpError(404, 'Found report not found');

          // If the found report had an AWAITING_DEPOSIT placeholder item, close/hide that duplicate placeholder non-destructively
          const placeholderRes = await tx.query<{ id: string }>(
            `SELECT id FROM items WHERE found_report_id = $1 AND id != $2`,
            [fr.id, itemId]
          );
          const placeholder = placeholderRes.rows[0];
          if (placeholder) {
            await tx.query(
              `UPDATE items SET found_report_id = NULL, custody_status = 'ARCHIVED', is_public_listed = FALSE, updated_at = NOW() WHERE id = $1`,
              [placeholder.id]
            );
            await tx.query(
              `INSERT INTO custody_history (item_id, event_type, from_status, to_status, actor_user_id, notes)
               VALUES ($1, 'LINKED_TO_MANUAL_ITEM', 'AWAITING_DEPOSIT', 'ARCHIVED', $2, $3)`,
              [placeholder.id, user.id, `Consolidated into physical item ${itemId}`]
            );
          }

          await tx.query(
            `UPDATE items SET found_report_id = $1, updated_at = NOW() WHERE id = $2`,
            [fr.id, itemId]
          );
          await tx.query(
            `UPDATE found_reports SET report_status = 'MATCHED_LINKED', updated_at = NOW() WHERE id = $1`,
            [fr.id]
          );

          await tx.query(
            `INSERT INTO custody_history (item_id, event_type, from_status, to_status, actor_user_id, notes)
             VALUES ($1, 'FOUND_REPORT_LINKED', $2, $2, $3, $4)`,
            [
              itemId,
              item.custody_status,
              user.id,
              body.notes ?? `Linked manual inventory item to online found report ${fr.report_ref}.`,
            ]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'LINK_FOUND_REPORT_TO_ITEM',
            targetTable: 'items',
            targetId: itemId,
            beforeState: { found_report_id: null },
            afterState: { found_report_id: fr.id, report_ref: fr.report_ref },
            ipAddress: extractValidIp(req),
          });
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Phase 4: Admin Claims Verification & Split Comparison ---
  router.get('/claims', async (req, res, next) => {
    try {
      const user = req.user!;
      const statusFilter =
        typeof req.query.claimStatus === 'string' && req.query.claimStatus
          ? req.query.claimStatus
          : null;

      const claims = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const params: unknown[] = [];
          let where = 'TRUE';
          if (statusFilter) {
            params.push(statusFilter);
            where = `c.claim_status = $1`;
          }

          const resClaims = await tx.query<{
            id: string;
            claim_ref: string;
            item_id: string;
            item_name: string;
            physical_item_id: string | null;
            custody_status: string;
            claimant_id: string;
            claimant_name: string;
            claimant_institutional_id: string;
            claimant_email: string;
            claimant_phone: string | null;
            ownership_explanation: string;
            private_clues_provided: string;
            claim_status: string;
            reviewed_by_admin_id: string | null;
            rejection_reason: string | null;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT c.id, c.claim_ref, c.item_id, i.item_name, i.physical_item_id,
                    i.custody_status, c.claimant_id, u.full_name AS claimant_name,
                    u.institutional_id AS claimant_institutional_id,
                    u.email AS claimant_email, u.phone AS claimant_phone,
                    c.ownership_explanation, c.private_clues_provided,
                    c.claim_status, c.reviewed_by_admin_id, c.rejection_reason,
                    c.created_at::text, c.updated_at::text
             FROM claims c
             JOIN items i ON i.id = c.item_id
             JOIN users u ON u.id = c.claimant_id
             WHERE ${where}
             ORDER BY c.created_at DESC`,
            params
          );

          return resClaims.rows.map((r) => ({
            id: r.id,
            claimRef: r.claim_ref,
            itemId: r.item_id,
            itemName: r.item_name,
            physicalItemId: r.physical_item_id,
            custodyStatus: r.custody_status,
            claimantId: r.claimant_id,
            claimantName: r.claimant_name,
            claimantInstitutionalId: r.claimant_institutional_id,
            claimantEmail: r.claimant_email,
            claimantPhone: r.claimant_phone,
            ownershipExplanation: r.ownership_explanation,
            privateCluesProvided: r.private_clues_provided,
            claimStatus: r.claim_status,
            reviewedByAdminId: r.reviewed_by_admin_id,
            rejectionReason: r.rejection_reason,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          }));
        }
      );

      res.json({ claims });
    } catch (err) {
      next(err);
    }
  });

  router.get('/claims/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const claimId = String(req.params.id);

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const cRes = await tx.query<{
            id: string;
            claim_ref: string;
            item_id: string;
            item_name: string;
            physical_item_id: string | null;
            public_description: string;
            custody_status: string;
            storage_code: string | null;
            claimant_id: string;
            claimant_name: string;
            claimant_institutional_id: string;
            claimant_email: string;
            claimant_phone: string | null;
            ownership_explanation: string;
            private_clues_provided: string;
            claim_status: string;
            rejection_reason: string | null;
            created_at: string;
          }>(
            `SELECT c.id, c.claim_ref, c.item_id, i.item_name, i.physical_item_id,
                    i.public_description, i.custody_status, sl.code AS storage_code,
                    c.claimant_id, u.full_name AS claimant_name,
                    u.institutional_id AS claimant_institutional_id,
                    u.email AS claimant_email, u.phone AS claimant_phone,
                    c.ownership_explanation, c.private_clues_provided,
                    c.claim_status, c.rejection_reason, c.created_at::text
             FROM claims c
             JOIN items i ON i.id = c.item_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             JOIN users u ON u.id = c.claimant_id
             WHERE c.id = $1`,
            [claimId]
          );
          const claim = cRes.rows[0];
          if (!claim) throw new HttpError(404, 'Claim not found');

          const [adminCluesRes, evRes, receiptRes] = await Promise.all([
            tx.query<{
              id: string;
              clue_label: string;
              clue_detail: string;
              created_at: string;
            }>(
              `SELECT id, clue_label, clue_detail, created_at::text
               FROM private_ownership_clues
               WHERE item_id = $1
               ORDER BY created_at ASC`,
              [claim.item_id]
            ),
            tx.query<{
              id: string;
              original_filename: string;
              mime_type: string;
              size_bytes: number;
              visibility: 'PUBLIC_SAFE' | 'PRIVATE_ADMIN';
              scan_status: 'PENDING' | 'CLEAN' | 'QUARANTINED';
              uploaded_at: string;
            }>(
              `SELECT id, original_filename, mime_type, size_bytes, visibility, scan_status, uploaded_at::text
               FROM evidence_files
               WHERE entity_type = 'CLAIM' AND entity_id = $1`,
              [claim.id]
            ),
            tx.query<{ internal_notes: string | null; received_at: string }>(
              `SELECT internal_notes, received_at::text FROM physical_receipts WHERE item_id = $1`,
              [claim.item_id]
            ),
          ]);

          return {
            claim: {
              id: claim.id,
              claimRef: claim.claim_ref,
              itemId: claim.item_id,
              itemName: claim.item_name,
              physicalItemId: claim.physical_item_id,
              publicDescription: claim.public_description,
              custodyStatus: claim.custody_status,
              storageCode: claim.storage_code,
              claimantId: claim.claimant_id,
              claimantName: claim.claimant_name,
              claimantInstitutionalId: claim.claimant_institutional_id,
              claimantEmail: claim.claimant_email,
              claimantPhone: claim.claimant_phone,
              ownershipExplanation: claim.ownership_explanation,
              privateCluesProvided: claim.private_clues_provided,
              claimStatus: claim.claim_status,
              rejectionReason: claim.rejection_reason,
              createdAt: claim.created_at,
            },
            adminPrivateClues: adminCluesRes.rows.map((cl) => ({
              id: cl.id,
              clueLabel: cl.clue_label,
              clueDetail: cl.clue_detail,
              createdAt: cl.created_at,
            })),
            physicalInternalNotes: receiptRes.rows[0]?.internal_notes ?? null,
            evidenceFiles: evRes.rows.map((ev) => ({
              id: ev.id,
              originalFilename: ev.original_filename,
              mimeType: ev.mime_type,
              sizeBytes: ev.size_bytes,
              visibility: ev.visibility,
              scanStatus: ev.scan_status,
              signedUrl: `/api/v1/files/${ev.id}/private?token=${encodeURIComponent(
                signFileAccessToken(ev.id, user.id)
              )}`,
              uploadedAt: ev.uploaded_at,
            })),
          };
        }
      );

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/claims/:id/review', async (req, res, next) => {
    try {
      const user = req.user!;
      const claimId = String(req.params.id);
      const body = reviewClaimSchema.parse(req.body);

      const updated = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const cRes = await tx.query<{
            id: string;
            claim_ref: string;
            item_id: string;
            claimant_id: string;
            claim_status: string;
            custody_status: string;
            item_name: string;
          }>(
            `SELECT c.id, c.claim_ref, c.item_id, c.claimant_id, c.claim_status,
                    i.custody_status, i.item_name
             FROM claims c
             JOIN items i ON i.id = c.item_id
             WHERE c.id = $1`,
            [claimId]
          );
          const claim = cRes.rows[0];
          if (!claim) throw new HttpError(404, 'Claim not found');

          if (
            ['COMPLETED_RETURNED', 'REJECTED', 'WITHDRAWN'].includes(
              claim.claim_status
            )
          ) {
            throw new HttpError(
              409,
              `Cannot review claim in terminal status ${claim.claim_status}`
            );
          }

          let nextClaimStatus = claim.claim_status;
          let nextCustodyStatus = claim.custody_status;
          let notifTitle = '';
          let notifBody = '';

          if (body.action === 'UNDER_REVIEW') {
            nextClaimStatus = 'UNDER_REVIEW';
            await tx.query(
              `UPDATE claims SET claim_status = 'UNDER_REVIEW', reviewed_by_admin_id = $1, updated_at = NOW() WHERE id = $2`,
              [user.id, claimId]
            );
            notifTitle = `Claim ${claim.claim_ref} Under Review`;
            notifBody = `An administrator is reviewing your ownership details for "${claim.item_name}".`;
          } else if (body.action === 'INFO_REQUESTED') {
            nextClaimStatus = 'INFO_REQUESTED';
            await tx.query(
              `UPDATE claims SET claim_status = 'INFO_REQUESTED', reviewed_by_admin_id = $1, updated_at = NOW() WHERE id = $2`,
              [user.id, claimId]
            );
            await tx.query(
              `INSERT INTO private_messages (claim_id, sender_user_id, message_body)
               VALUES ($1, $2, $3)`,
              [claimId, user.id, body.messageToClaimant!]
            );
            notifTitle = `Additional Info Requested (${claim.claim_ref})`;
            notifBody = body.messageToClaimant!.slice(0, 140);
          } else if (body.action === 'APPROVE_FOR_VERIFICATION') {
            if (claim.custody_status === 'AWAITING_DEPOSIT') {
              throw new HttpError(
                409,
                'Cannot approve claim before item is physically deposited and received by BIET Admin'
              );
            }
            if (claim.custody_status === 'RETURNED') {
              throw new HttpError(409, 'Item has already been returned');
            }
            // HARD INVARIANT: Online approval NEVER sets custody_status = 'RETURNED'
            nextClaimStatus = body.readyStatus ?? 'VERIFICATION_PENDING';
            nextCustodyStatus = 'READY_FOR_COLLECTION';

            await tx.query(
              `UPDATE claims
               SET claim_status = $1, reviewed_by_admin_id = $2, updated_at = NOW()
               WHERE id = $3`,
              [nextClaimStatus, user.id, claimId]
            );
            await tx.query(
              `UPDATE items
               SET custody_status = 'READY_FOR_COLLECTION', updated_at = NOW()
               WHERE id = $1`,
              [claim.item_id]
            );
            await tx.query(
              `INSERT INTO custody_history (
                 item_id, event_type, from_status, to_status, actor_user_id, related_claim_id, notes
               )
               VALUES ($1, 'CLAIM_VERIFICATION_APPROVED', $2, 'READY_FOR_COLLECTION', $3, $4, $5)`,
              [
                claim.item_id,
                claim.custody_status,
                user.id,
                claimId,
                `Claim ${claim.claim_ref} approved for in-person verification. Physical handover still required before RETURNED.`,
              ]
            );
            if (body.messageToClaimant?.trim()) {
              await tx.query(
                `INSERT INTO private_messages (claim_id, sender_user_id, message_body)
                 VALUES ($1, $2, $3)`,
                [claimId, user.id, body.messageToClaimant.trim()]
              );
            }
            notifTitle = `Claim Approved for In-Person Verification (${claim.claim_ref})`;
            notifBody = `Please visit the BIET Administrative Office Lost & Found Desk with your BIET ID card to complete physical verification & collect "${claim.item_name}".`;
          } else if (body.action === 'REJECT') {
            nextClaimStatus = 'REJECTED';
            await tx.query(
              `UPDATE claims
               SET claim_status = 'REJECTED', rejection_reason = $1, reviewed_by_admin_id = $2, updated_at = NOW()
               WHERE id = $3`,
              [body.rejectionReason!, user.id, claimId]
            );
            notifTitle = `Claim Rejected (${claim.claim_ref})`;
            notifBody = `Reason: ${body.rejectionReason}`;
          }

          await tx.query(
            `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
             VALUES ($1, $2, $3, 'CLAIM', $4)`,
            [claim.claimant_id, notifTitle, notifBody, claimId]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: `CLAIM_${body.action}`,
            targetTable: 'claims',
            targetId: claimId,
            beforeState: {
              claim_status: claim.claim_status,
              custody_status: claim.custody_status,
            },
            afterState: {
              claim_status: nextClaimStatus,
              custody_status: nextCustodyStatus,
              rejection_reason: body.rejectionReason ?? null,
            },
            ipAddress: extractValidIp(req),
          });

          return {
            claimId,
            claimStatus: nextClaimStatus,
            custodyStatus: nextCustodyStatus,
          };
        }
      );

      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // --- Phase 5: In-Person Verification & Physical Handover ---
  router.get('/returns/queue', async (req, res, next) => {
    try {
      const user = req.user!;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const params: unknown[] = [];
          let searchClause = '';
          if (q) {
            params.push(q);
            searchClause = `AND (c.claim_ref ILIKE '%' || $1 || '%' OR COALESCE(i.physical_item_id, '') ILIKE '%' || $1 || '%' OR i.item_name ILIKE '%' || $1 || '%' OR u.institutional_id ILIKE '%' || $1 || '%')`;
          }

          const readyRes = await tx.query<{
            claim_id: string;
            claim_ref: string;
            claim_status: string;
            item_id: string;
            physical_item_id: string | null;
            item_name: string;
            custody_status: string;
            storage_code: string | null;
            claimant_id: string;
            claimant_name: string;
            claimant_institutional_id: string;
            private_clues_provided: string;
          }>(
            `SELECT c.id AS claim_id, c.claim_ref, c.claim_status,
                    i.id AS item_id, i.physical_item_id, i.item_name,
                    i.custody_status, sl.code AS storage_code,
                    c.claimant_id, u.full_name AS claimant_name,
                    u.institutional_id AS claimant_institutional_id,
                    c.private_clues_provided
             FROM claims c
             JOIN items i ON i.id = c.item_id
             JOIN users u ON u.id = c.claimant_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             WHERE c.claim_status IN ('VERIFICATION_PENDING', 'VERIFIED_READY')
               AND i.custody_status != 'RETURNED'
               ${searchClause}
             ORDER BY c.updated_at DESC`,
            params
          );

          const completedRes = await tx.query<{
            id: string;
            receipt_number: string;
            claim_id: string;
            claim_ref: string;
            item_id: string;
            physical_item_id: string | null;
            item_name: string;
            recipient_name: string;
            recipient_institutional_id: string;
            recipient_id_checked: string;
            verified_by_admin_name: string;
            handed_over_at: string;
            notes: string | null;
          }>(
            `SELECT cr.id, cr.receipt_number, cr.claim_id, c.claim_ref,
                    cr.item_id, i.physical_item_id, i.item_name,
                    rec.full_name AS recipient_name, rec.institutional_id AS recipient_institutional_id,
                    cr.recipient_id_checked, adm.full_name AS verified_by_admin_name,
                    cr.handed_over_at::text, cr.notes
             FROM collection_records cr
             JOIN claims c ON c.id = cr.claim_id
             JOIN items i ON i.id = cr.item_id
             JOIN users rec ON rec.id = cr.recipient_user_id
             JOIN users adm ON adm.id = cr.verified_by_admin_id
             ORDER BY cr.handed_over_at DESC
             LIMIT 50`
          );

          return {
            readyForHandover: readyRes.rows.map((r) => ({
              claimId: r.claim_id,
              claimRef: r.claim_ref,
              claimStatus: r.claim_status,
              itemId: r.item_id,
              physicalItemId: r.physical_item_id,
              itemName: r.item_name,
              custodyStatus: r.custody_status,
              storageCode: r.storage_code,
              claimantId: r.claimant_id,
              claimantName: r.claimant_name,
              claimantInstitutionalId: r.claimant_institutional_id,
              privateCluesProvided: r.private_clues_provided,
            })),
            completedReceipts: completedRes.rows.map((r) => ({
              id: r.id,
              receiptNumber: r.receipt_number,
              claimId: r.claim_id,
              claimRef: r.claim_ref,
              itemId: r.item_id,
              physicalItemId: r.physical_item_id,
              itemName: r.item_name,
              recipientName: r.recipient_name,
              recipientInstitutionalId: r.recipient_institutional_id,
              recipientIdChecked: r.recipient_id_checked,
              verifiedByAdminName: r.verified_by_admin_name,
              handedOverAt: r.handed_over_at,
              notes: r.notes,
            })),
          };
        }
      );

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // Confirm Physical Handover — ONLY path that sets custody_status = 'RETURNED'
  router.post('/returns/handover', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = confirmHandoverSchema.parse(req.body);

      const result = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const cRes = await tx.query<{
            id: string;
            claim_ref: string;
            claim_status: string;
            claimant_id: string;
            item_id: string;
            item_name: string;
            physical_item_id: string | null;
            custody_status: string;
            found_report_id: string | null;
          }>(
            `SELECT c.id, c.claim_ref, c.claim_status, c.claimant_id,
                    i.id AS item_id, i.item_name, i.physical_item_id,
                    i.custody_status, i.found_report_id
             FROM claims c
             JOIN items i ON i.id = c.item_id
             WHERE c.id = $1`,
            [body.claimId]
          );
          const claim = cRes.rows[0];
          if (!claim) throw new HttpError(404, 'Claim not found');

          if (
            !['VERIFICATION_PENDING', 'VERIFIED_READY'].includes(
              claim.claim_status
            )
          ) {
            throw new HttpError(
              409,
              `Claim ${claim.claim_ref} must be approved for in-person verification before handover (current: ${claim.claim_status})`
            );
          }

          if (claim.custody_status === 'AWAITING_DEPOSIT') {
            throw new HttpError(409, 'Item has not been physically received by BIET Admin yet');
          }
          if (claim.custody_status === 'RETURNED') {
            throw new HttpError(409, 'Item has already been physically returned');
          }

          const receiptNumber = await generateNextRef(tx, 'RCPT');

          const recRes = await tx.query<{
            id: string;
            receipt_number: string;
            handed_over_at: string;
          }>(
            `INSERT INTO collection_records (
               receipt_number, item_id, claim_id, verified_by_admin_id,
               recipient_user_id, recipient_id_checked, verification_outcome,
               receipt_pdf_storage_key, notes
             )
             VALUES ($1, $2, $3, $4, $5, $6, 'VERIFIED', $7, $8)
             RETURNING id, receipt_number, handed_over_at::text`,
            [
              receiptNumber,
              claim.item_id,
              claim.id,
              user.id,
              claim.claimant_id,
              body.recipientIdChecked,
              `receipts/${receiptNumber}.pdf`,
              body.notes ?? null,
            ]
          );
          const record = recRes.rows[0]!;

          await tx.query(
            `UPDATE items
             SET custody_status = 'RETURNED', is_public_listed = FALSE, updated_at = NOW()
             WHERE id = $1`,
            [claim.item_id]
          );

          await tx.query(
            `UPDATE claims
             SET claim_status = 'COMPLETED_RETURNED', reviewed_by_admin_id = $1, updated_at = NOW()
             WHERE id = $2`,
            [user.id, claim.id]
          );

          if (claim.found_report_id) {
            await tx.query(
              `UPDATE found_reports SET report_status = 'CLOSED', updated_at = NOW() WHERE id = $1`,
              [claim.found_report_id]
            );
          }

          await tx.query(
            `INSERT INTO custody_history (
               item_id, event_type, from_status, to_status, actor_user_id,
               related_claim_id, notes
             )
             VALUES ($1, 'PHYSICAL_HANDOVER_RETURNED', $2, 'RETURNED', $3, $4, $5)`,
            [
              claim.item_id,
              claim.custody_status,
              user.id,
              claim.id,
              `Physical handover verified in person. Receipt ${record.receipt_number}, ID checked: ${body.recipientIdChecked}.`,
            ]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CONFIRM_PHYSICAL_HANDOVER',
            targetTable: 'collection_records',
            targetId: record.id,
            beforeState: {
              custody_status: claim.custody_status,
              claim_status: claim.claim_status,
            },
            afterState: {
              custody_status: 'RETURNED',
              claim_status: 'COMPLETED_RETURNED',
              receipt_number: record.receipt_number,
            },
            ipAddress: extractValidIp(req),
          });

          await tx.query(
            `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
             VALUES ($1, $2, $3, 'CLAIM', $4)`,
            [
              claim.claimant_id,
              `Item Returned — Receipt ${record.receipt_number}`,
              `Your item "${claim.item_name}" was handed over after in-person verification. Download your Collection Receipt ${record.receipt_number} from My Activity.`,
              claim.id,
            ]
          );

          return {
            collectionRecordId: record.id,
            receiptNumber: record.receipt_number,
            handedOverAt: record.handed_over_at,
            custodyStatus: 'RETURNED',
            claimStatus: 'COMPLETED_RETURNED',
          };
        }
      );

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Phase 6: Users, System Owner Role Granting, Escalations, Audit Logs & Settings ---
  router.get('/users', async (req, res, next) => {
    try {
      const user = req.user!;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const roleCode = typeof req.query.roleCode === 'string' ? req.query.roleCode.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      const users = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const where: string[] = ['TRUE'];
          const params: unknown[] = [];

          if (q) {
            params.push(q);
            const idx = params.length;
            where.push(
              `(u.full_name ILIKE '%' || $${idx} || '%' OR u.institutional_id ILIKE '%' || $${idx} || '%' OR u.email ILIKE '%' || $${idx} || '%')`
            );
          }
          if (roleCode) {
            params.push(roleCode);
            where.push(`r.code = $${params.length}`);
          }
          if (status) {
            params.push(status);
            where.push(`u.status = $${params.length}`);
          }

          const rows = await tx.query<{
            id: string;
            institutional_id: string;
            full_name: string;
            email: string;
            phone: string | null;
            department: string | null;
            role_code: string;
            role_name: string;
            status: string;
            created_at: string;
          }>(
            `SELECT u.id, u.institutional_id, u.full_name, u.email, u.phone, u.department,
                    r.code AS role_code, r.name AS role_name, u.status, u.created_at::text
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE ${where.join(' AND ')}
             ORDER BY (r.code = 'SYSTEM_OWNER') DESC, (r.code = 'ADMIN') DESC, u.full_name ASC`,
            params
          );

          return rows.rows.map((u) => ({
            id: u.id,
            institutionalId: u.institutional_id,
            fullName: u.full_name,
            email: u.email,
            phone: u.phone,
            department: u.department,
            roleCode: u.role_code,
            roleName: u.role_name,
            status: u.status,
            createdAt: u.created_at,
          }));
        }
      );

      res.json({ users });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/status', async (req, res, next) => {
    try {
      const actor = req.user!;
      const targetUserId = String(req.params.id);
      const body = updateUserStatusSchema.parse(req.body);

      if (targetUserId === actor.id && body.status !== 'ACTIVE') {
        throw new HttpError(400, 'You cannot deactivate your own active account');
      }

      await db.withContext(
        { userId: actor.id, roleCode: actor.roleCode },
        async (tx) => {
          const tRes = await tx.query<{
            id: string;
            status: string;
            role_code: string;
            institutional_id: string;
          }>(
            `SELECT u.id, u.status, r.code AS role_code, u.institutional_id
             FROM users u JOIN roles r ON r.id = u.role_id
             WHERE u.id = $1`,
            [targetUserId]
          );
          const target = tRes.rows[0];
          if (!target) throw new HttpError(404, 'User not found');

          if (target.role_code === 'SYSTEM_OWNER' && actor.roleCode !== 'SYSTEM_OWNER') {
            throw new HttpError(403, 'Cannot modify System Owner account status');
          }

          await tx.query(
            `UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2`,
            [body.status, targetUserId]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: actor.id,
            actionCode: 'UPDATE_USER_STATUS',
            targetTable: 'users',
            targetId: targetUserId,
            beforeState: { status: target.status },
            afterState: { status: body.status },
            ipAddress: extractValidIp(req),
          });
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Exclusively System Owner: Authorise / Revoke Administrator role
  router.patch('/users/:id/role', requireSystemOwner, async (req, res, next) => {
    try {
      const owner = req.user!;
      const targetUserId = String(req.params.id);
      const body = updateUserRoleSchema.parse(req.body);

      await db.withContext(
        { userId: owner.id, roleCode: owner.roleCode },
        async (tx) => {
          const tRes = await tx.query<{
            id: string;
            role_code: string;
            institutional_id: string;
          }>(
            `SELECT u.id, r.code AS role_code, u.institutional_id
             FROM users u JOIN roles r ON r.id = u.role_id
             WHERE u.id = $1`,
            [targetUserId]
          );
          const target = tRes.rows[0];
          if (!target) throw new HttpError(404, 'User not found');
          if (target.role_code === 'SYSTEM_OWNER') {
            throw new HttpError(409, 'System Owner role cannot be reassigned');
          }

          const roleRes = await tx.query<{ id: number }>(
            `SELECT id FROM roles WHERE code = $1`,
            [body.roleCode]
          );
          const nextRoleId = roleRes.rows[0]?.id;
          if (!nextRoleId) throw new HttpError(400, 'Invalid roleCode');

          await tx.query(
            `UPDATE users SET role_id = $1, updated_at = NOW() WHERE id = $2`,
            [nextRoleId, targetUserId]
          );

          await appendAdminAuditLog(tx, {
            adminUserId: owner.id,
            actionCode:
              body.roleCode === 'ADMIN'
                ? 'SYSTEM_OWNER_AUTHORISE_ADMIN'
                : 'SYSTEM_OWNER_REVOKE_ADMIN',
            targetTable: 'users',
            targetId: targetUserId,
            beforeState: { role_code: target.role_code },
            afterState: { role_code: body.roleCode },
            ipAddress: extractValidIp(req),
          });
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Read-Only Append-Only Admin Activity Logs
  router.get('/audit-logs', async (req, res, next) => {
    try {
      const user = req.user!;
      const actionCode =
        typeof req.query.actionCode === 'string' ? req.query.actionCode.trim() : '';

      const logs = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const params: unknown[] = [];
          let where = 'TRUE';
          if (actionCode) {
            params.push(actionCode);
            where = `a.action_code ILIKE '%' || $1 || '%'`;
          }

          const rows = await tx.query<{
            id: number;
            admin_user_id: string;
            admin_name: string;
            admin_institutional_id: string;
            action_code: string;
            target_table: string;
            target_id: string;
            before_state: Record<string, unknown> | null;
            after_state: Record<string, unknown> | null;
            ip_address: string | null;
            created_at: string;
          }>(
            `SELECT a.id, a.admin_user_id, u.full_name AS admin_name,
                    u.institutional_id AS admin_institutional_id,
                    a.action_code, a.target_table, a.target_id,
                    a.before_state, a.after_state, a.ip_address::text, a.created_at::text
             FROM admin_activity_logs a
             JOIN users u ON u.id = a.admin_user_id
             WHERE ${where}
             ORDER BY a.id DESC
             LIMIT 200`,
            params
          );

          return rows.rows.map((r) => ({
            id: r.id,
            adminUserId: r.admin_user_id,
            adminName: r.admin_name,
            adminInstitutionalId: r.admin_institutional_id,
            actionCode: r.action_code,
            targetTable: r.target_table,
            targetId: r.target_id,
            beforeState: r.before_state,
            afterState: r.after_state,
            ipAddress: r.ip_address,
            createdAt: r.created_at,
          }));
        }
      );

      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  // Unclaimed-Item Escalation Queue & Manual Reminder Trigger
  router.get('/escalations', async (req, res, next) => {
    try {
      const user = req.user!;
      const data = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const escalatedRes = await tx.query<{
            id: string;
            physical_item_id: string | null;
            item_name: string;
            custody_status: string;
            storage_code: string | null;
            received_at: string | null;
            days_in_custody: number;
          }>(
            `SELECT i.id, i.physical_item_id, i.item_name, i.custody_status,
                    sl.code AS storage_code,
                    COALESCE(pr.received_at, i.created_at)::text AS received_at,
                    FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(pr.received_at, i.created_at))) / 86400)::int AS days_in_custody
             FROM items i
             LEFT JOIN physical_receipts pr ON pr.item_id = i.id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             WHERE i.custody_status = 'UNCLAIMED_ESCALATED'
             ORDER BY COALESCE(pr.received_at, i.created_at) ASC`
          );

          const dispatchesRes = await tx.query<{
            id: string;
            item_id: string;
            item_name: string;
            physical_item_id: string | null;
            reminder_name: string;
            days_unclaimed: number;
            dispatched_at: string;
            notes: string | null;
          }>(
            `SELECT d.id, d.item_id, i.item_name, i.physical_item_id,
                    rc.name AS reminder_name, rc.days_unclaimed,
                    d.dispatched_at::text, d.notes
             FROM item_reminder_dispatches d
             JOIN items i ON i.id = d.item_id
             JOIN reminder_configurations rc ON rc.id = d.reminder_config_id
             ORDER BY d.dispatched_at DESC
             LIMIT 100`
          );

          return {
            escalatedItems: escalatedRes.rows.map((r) => ({
              id: r.id,
              physicalItemId: r.physical_item_id,
              itemName: r.item_name,
              custodyStatus: r.custody_status,
              storageCode: r.storage_code,
              receivedAt: r.received_at,
              daysInCustody: r.days_in_custody,
            })),
            dispatches: dispatchesRes.rows.map((d) => ({
              id: d.id,
              itemId: d.item_id,
              itemName: d.item_name,
              physicalItemId: d.physical_item_id,
              reminderName: d.reminder_name,
              daysUnclaimed: d.days_unclaimed,
              dispatchedAt: d.dispatched_at,
              notes: d.notes,
            })),
          };
        }
      );

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/escalations/run', async (req, res, next) => {
    try {
      const user = req.user!;
      const result = await runUnclaimedReminderJob(
        db,
        user.id,
        extractValidIp(req)
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // CSV & PDF Audit/Custody Exports
  router.get('/reports/export.csv', async (req, res, next) => {
    try {
      const user = req.user!;
      const csvRows = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            physical_item_id: string | null;
            item_name: string;
            category_name: string;
            registration_source: string;
            custody_status: string;
            storage_code: string | null;
            created_at: string;
          }>(
            `SELECT i.physical_item_id, i.item_name, c.name AS category_name,
                    i.registration_source, i.custody_status, sl.code AS storage_code,
                    i.created_at::text
             FROM items i
             JOIN categories c ON c.id = i.category_id
             LEFT JOIN storage_locations sl ON sl.id = i.storage_location_id
             ORDER BY i.created_at DESC`
          );
          return r.rows;
        }
      );

      const escapeCsv = (val: string | null | undefined) => {
        const s = String(val ?? '');
        return `"${s.replace(/"/g, '""')}"`;
      };

      const lines = [
        'PhysicalItemID,ItemName,Category,Source,CustodyStatus,StorageBin,CreatedAt',
        ...csvRows.map((row) =>
          [
            escapeCsv(row.physical_item_id ?? 'UNASSIGNED'),
            escapeCsv(row.item_name),
            escapeCsv(row.category_name),
            escapeCsv(row.registration_source),
            escapeCsv(row.custody_status),
            escapeCsv(row.storage_code ?? ''),
            escapeCsv(row.created_at),
          ].join(',')
        ),
      ];

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="biet-lost-found-inventory.csv"'
      );
      res.send(lines.join('\n'));
    } catch (err) {
      next(err);
    }
  });

  router.get('/reports/export.pdf', async (req, res, next) => {
    try {
      const user = req.user!;
      const reportData = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const [countsRes, logsRes] = await Promise.all([
            tx.query<{ status: string; count: string }>(
              `SELECT custody_status AS status, COUNT(*)::text AS count FROM items GROUP BY custody_status ORDER BY custody_status`
            ),
            tx.query<{
              id: number;
              action_code: string;
              admin_name: string;
              target_table: string;
              target_id: string;
              created_at: string;
            }>(
              `SELECT a.id, a.action_code, u.full_name AS admin_name,
                      a.target_table, a.target_id, a.created_at::text
               FROM admin_activity_logs a
               JOIN users u ON u.id = a.admin_user_id
               ORDER BY a.id DESC LIMIT 40`
            ),
          ]);

          return {
            generatedAt: new Date().toISOString(),
            generatedBy: `${user.fullName} (${user.institutionalId})`,
            countsByStatus: countsRes.rows.map((r) => ({
              status: r.status,
              count: Number(r.count),
            })),
            recentLogs: logsRes.rows.map((l) => ({
              id: l.id,
              actionCode: l.action_code,
              adminName: l.admin_name,
              targetTable: l.target_table,
              targetId: l.target_id,
              createdAt: l.created_at,
            })),
          };
        }
      );

      const pdfBuf = await generateAdminSummaryPdf(reportData);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="biet-lost-found-audit-report.pdf"'
      );
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  // Database-Driven Settings CRUD (Categories, Campus Locations, Storage Locations, Reminders)
  router.post('/settings/categories', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = categoryPayloadSchema.parse(req.body);
      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{ id: number; name: string; is_active: boolean }>(
            `INSERT INTO categories (name, is_active) VALUES ($1, $2) RETURNING id, name, is_active`,
            [body.name, body.isActive ?? true]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CREATE_CATEGORY',
            targetTable: 'categories',
            targetId: String(r.rows[0]!.id),
            afterState: { name: body.name },
            ipAddress: extractValidIp(req),
          });
          return r.rows[0]!;
        }
      );
      res.status(201).json({
        category: { id: created.id, name: created.name, isActive: created.is_active },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings/categories/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const id = Number(req.params.id);
      const body = categoryPayloadSchema.partial().parse(req.body);
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE categories
             SET name = COALESCE($1, name),
                 is_active = COALESCE($2, is_active)
             WHERE id = $3`,
            [body.name ?? null, body.isActive ?? null, id]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'UPDATE_CATEGORY',
            targetTable: 'categories',
            targetId: String(id),
            afterState: body,
            ipAddress: extractValidIp(req),
          });
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/campus-locations', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = campusLocationPayloadSchema.parse(req.body);
      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            id: number;
            name: string;
            building_zone: string | null;
            is_active: boolean;
          }>(
            `INSERT INTO campus_locations (name, building_zone, is_active)
             VALUES ($1, $2, $3) RETURNING id, name, building_zone, is_active`,
            [body.name, body.buildingZone ?? null, body.isActive ?? true]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CREATE_CAMPUS_LOCATION',
            targetTable: 'campus_locations',
            targetId: String(r.rows[0]!.id),
            afterState: { name: body.name },
            ipAddress: extractValidIp(req),
          });
          return r.rows[0]!;
        }
      );
      res.status(201).json({
        campusLocation: {
          id: created.id,
          name: created.name,
          buildingZone: created.building_zone,
          isActive: created.is_active,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings/campus-locations/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const id = Number(req.params.id);
      const body = campusLocationPayloadSchema.partial().parse(req.body);
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE campus_locations
             SET name = COALESCE($1, name),
                 building_zone = CASE WHEN $2::boolean THEN $3 ELSE building_zone END,
                 is_active = COALESCE($4, is_active)
             WHERE id = $5`,
            [
              body.name ?? null,
              body.buildingZone !== undefined,
              body.buildingZone ?? null,
              body.isActive ?? null,
              id,
            ]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'UPDATE_CAMPUS_LOCATION',
            targetTable: 'campus_locations',
            targetId: String(id),
            afterState: body,
            ipAddress: extractValidIp(req),
          });
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/storage-locations', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = storageLocationPayloadSchema.parse(req.body);
      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            id: number;
            code: string;
            description: string;
            is_active: boolean;
          }>(
            `INSERT INTO storage_locations (code, description, is_active)
             VALUES ($1, $2, $3) RETURNING id, code, description, is_active`,
            [body.code, body.description, body.isActive ?? true]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CREATE_STORAGE_LOCATION',
            targetTable: 'storage_locations',
            targetId: String(r.rows[0]!.id),
            afterState: { code: body.code },
            ipAddress: extractValidIp(req),
          });
          return r.rows[0]!;
        }
      );
      res.status(201).json({
        storageLocation: {
          id: created.id,
          code: created.code,
          description: created.description,
          isActive: created.is_active,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings/storage-locations/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const id = Number(req.params.id);
      const body = storageLocationPayloadSchema.partial().parse(req.body);
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE storage_locations
             SET code = COALESCE($1, code),
                 description = COALESCE($2, description),
                 is_active = COALESCE($3, is_active)
             WHERE id = $4`,
            [body.code ?? null, body.description ?? null, body.isActive ?? null, id]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'UPDATE_STORAGE_LOCATION',
            targetTable: 'storage_locations',
            targetId: String(id),
            afterState: body,
            ipAddress: extractValidIp(req),
          });
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/reminders', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = reminderConfigPayloadSchema.parse(req.body);
      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            id: number;
            name: string;
            days_unclaimed: number;
            is_active: boolean;
            updated_at: string;
          }>(
            `INSERT INTO reminder_configurations (name, days_unclaimed, is_active, updated_by)
             VALUES ($1, $2, $3, $4)
             RETURNING id, name, days_unclaimed, is_active, updated_at::text`,
            [body.name, body.daysUnclaimed, body.isActive ?? true, user.id]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'CREATE_REMINDER_CONFIG',
            targetTable: 'reminder_configurations',
            targetId: String(r.rows[0]!.id),
            afterState: { name: body.name, days_unclaimed: body.daysUnclaimed },
            ipAddress: extractValidIp(req),
          });
          return r.rows[0]!;
        }
      );
      res.status(201).json({
        reminderConfig: {
          id: created.id,
          name: created.name,
          daysUnclaimed: created.days_unclaimed,
          isActive: created.is_active,
          updatedBy: user.id,
          updatedAt: created.updated_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings/reminders/:id', async (req, res, next) => {
    try {
      const user = req.user!;
      const id = Number(req.params.id);
      const body = reminderConfigPayloadSchema.partial().parse(req.body);
      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          await tx.query(
            `UPDATE reminder_configurations
             SET name = COALESCE($1, name),
                 days_unclaimed = COALESCE($2, days_unclaimed),
                 is_active = COALESCE($3, is_active),
                 updated_by = $4,
                 updated_at = NOW()
             WHERE id = $5`,
            [
              body.name ?? null,
              body.daysUnclaimed ?? null,
              body.isActive ?? null,
              user.id,
              id,
            ]
          );
          await appendAdminAuditLog(tx, {
            adminUserId: user.id,
            actionCode: 'UPDATE_REMINDER_CONFIG',
            targetTable: 'reminder_configurations',
            targetId: String(id),
            afterState: body,
            ipAddress: extractValidIp(req),
          });
        }
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
