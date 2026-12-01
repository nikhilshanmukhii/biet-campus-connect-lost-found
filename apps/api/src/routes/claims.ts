import { Router } from 'express';
import {
  ADMIN_ROLES,
  createClaimSchema,
  sendMessageSchema,
  type RoleCode,
} from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { signFileAccessToken } from '../utils/jwt.js';
import { generateNextRef } from '../utils/refs.js';

export function createClaimsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  // Submit ownership claim on an eligible item
  router.post('/', async (req, res, next) => {
    try {
      const user = req.user!;
      const body = createClaimSchema.parse(req.body);

      const created = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const itemRes = await tx.query<{
            id: string;
            item_name: string;
            custody_status: string;
          }>(
            `SELECT id, item_name, custody_status FROM items WHERE id = $1`,
            [body.itemId]
          );
          const item = itemRes.rows[0];
          if (!item) throw new HttpError(404, 'Item not found');

          if (
            ['RETURNED', 'CANCELLED_NOT_DEPOSITED', 'ARCHIVED'].includes(
              item.custody_status
            )
          ) {
            throw new HttpError(
              409,
              `Cannot submit claim: item status is ${item.custody_status}`
            );
          }

          const dupClaimRes = await tx.query<{ id: string; claim_ref: string }>(
            `SELECT id, claim_ref FROM claims
             WHERE item_id = $1 AND claimant_id = $2
               AND claim_status NOT IN ('REJECTED', 'WITHDRAWN')
             LIMIT 1`,
            [body.itemId, user.id]
          );
          if (dupClaimRes.rows[0]) {
            throw new HttpError(
              409,
              `You already have an active claim (${dupClaimRes.rows[0].claim_ref}) on this item`
            );
          }

          for (const fid of body.evidenceFileIds) {
            const fRes = await tx.query<{ id: string; owner_user_id: string }>(
              `SELECT id, owner_user_id FROM evidence_files WHERE id = $1`,
              [fid]
            );
            const f = fRes.rows[0];
            if (!f || f.owner_user_id !== user.id) {
              throw new HttpError(400, `Invalid evidence file ID: ${fid}`);
            }
          }

          const claimRef = await generateNextRef(tx, 'CLM');
          const claimRes = await tx.query<{
            id: string;
            claim_ref: string;
            item_id: string;
            claimant_id: string;
            ownership_explanation: string;
            private_clues_provided: string;
            claim_status: string;
            created_at: string;
          }>(
            `INSERT INTO claims (
               claim_ref, item_id, claimant_id,
               ownership_explanation, private_clues_provided, claim_status
             )
             VALUES ($1, $2, $3, $4, $5, 'CLAIM_SUBMITTED')
             RETURNING id, claim_ref, item_id, claimant_id,
                       ownership_explanation, private_clues_provided,
                       claim_status, created_at::text`,
            [
              claimRef,
              body.itemId,
              user.id,
              body.ownershipExplanation,
              body.privateCluesProvided,
            ]
          );

          const claim = claimRes.rows[0]!;
          if (body.evidenceFileIds.length > 0) {
            await tx.query(
              `UPDATE evidence_files
               SET entity_type = 'CLAIM', entity_id = $1, visibility = 'PRIVATE_ADMIN'
               WHERE id = ANY($2::uuid[]) AND owner_user_id = $3`,
              [claim.id, body.evidenceFileIds, user.id]
            );
          }

          return { claim, itemName: item.item_name };
        }
      );

      // Notify admins in authLookup/admin context so notification triggers cleanly
      await db.withContext({ roleCode: 'SYSTEM_OWNER' }, async (tx) => {
        const admins = await tx.query<{ id: string }>(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
           WHERE r.code IN ('ADMIN', 'SYSTEM_OWNER') AND u.status = 'ACTIVE'`
        );
        for (const adm of admins.rows) {
          await tx.query(
            `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
             VALUES ($1, $2, $3, 'CLAIM', $4)`,
            [
              adm.id,
              `New Claim ${created.claim.claim_ref}`,
              `${user.fullName} (${user.institutionalId}) submitted a claim for "${created.itemName}".`,
              created.claim.id,
            ]
          );
        }
      });

      res.status(201).json({
        claim: {
          id: created.claim.id,
          claimRef: created.claim.claim_ref,
          itemId: created.claim.item_id,
          claimStatus: created.claim.claim_status,
          createdAt: created.claim.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Get current user's own claims with signed evidence URLs and collection record (read-only)
  router.get('/my', async (req, res, next) => {
    try {
      const user = req.user!;
      const claims = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const resClaims = await tx.query<{
            id: string;
            claim_ref: string;
            item_id: string;
            item_name: string;
            physical_item_id: string | null;
            custody_status: string;
            claimant_id: string;
            ownership_explanation: string;
            private_clues_provided: string;
            claim_status: string;
            rejection_reason: string | null;
            created_at: string;
            updated_at: string;
            receipt_number: string | null;
            handed_over_at: string | null;
            recipient_id_checked: string | null;
            verification_outcome: string | null;
          }>(
            `SELECT c.id, c.claim_ref, c.item_id, i.item_name, i.physical_item_id,
                    i.custody_status, c.claimant_id, c.ownership_explanation,
                    c.private_clues_provided, c.claim_status, c.rejection_reason,
                    c.created_at::text, c.updated_at::text,
                    cr.receipt_number, cr.handed_over_at::text,
                    cr.recipient_id_checked, cr.verification_outcome
             FROM claims c
             JOIN items i ON i.id = c.item_id
             LEFT JOIN collection_records cr ON cr.claim_id = c.id
             WHERE c.claimant_id = $1
             ORDER BY c.created_at DESC`,
            [user.id]
          );

          const out = [];
          for (const row of resClaims.rows) {
            const evRes = await tx.query<{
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
              [row.id]
            );

            out.push({
              id: row.id,
              claimRef: row.claim_ref,
              itemId: row.item_id,
              itemName: row.item_name,
              physicalItemId: row.physical_item_id,
              custodyStatus: row.custody_status,
              claimantId: row.claimant_id,
              claimantName: user.fullName,
              claimantInstitutionalId: user.institutionalId,
              ownershipExplanation: row.ownership_explanation,
              privateCluesProvided: row.private_clues_provided,
              claimStatus: row.claim_status,
              reviewedByAdminId: null,
              reviewedByAdminName: null,
              rejectionReason: row.rejection_reason,
              createdAt: row.created_at,
              updatedAt: row.updated_at,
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
              collectionRecord: row.receipt_number
                ? {
                    receiptNumber: row.receipt_number,
                    handedOverAt: row.handed_over_at,
                    recipientIdChecked: row.recipient_id_checked,
                    verificationOutcome: row.verification_outcome,
                  }
                : null,
            });
          }

          return out;
        }
      );

      res.json({ claims });
    } catch (err) {
      next(err);
    }
  });

  // Withdraw own pending claim
  router.post('/:id/withdraw', async (req, res, next) => {
    try {
      const user = req.user!;
      const claimId = String(req.params.id);

      await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const cRes = await tx.query<{
            id: string;
            claimant_id: string;
            claim_status: string;
          }>(
            `SELECT id, claimant_id, claim_status FROM claims WHERE id = $1`,
            [claimId]
          );
          const claim = cRes.rows[0];
          if (!claim) throw new HttpError(404, 'Claim not found');
          if (claim.claimant_id !== user.id) {
            throw new HttpError(403, 'You can only withdraw your own claim');
          }
          if (['COMPLETED_RETURNED', 'REJECTED', 'WITHDRAWN'].includes(claim.claim_status)) {
            throw new HttpError(409, 'Claim can no longer be withdrawn');
          }
          await tx.query(
            `UPDATE claims SET claim_status = 'WITHDRAWN', updated_at = NOW() WHERE id = $1`,
            [claimId]
          );
        }
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Private Messages Thread on a Claim (Claimant or Admin only)
  router.get('/:id/messages', async (req, res, next) => {
    try {
      const user = req.user!;
      const claimId = String(req.params.id);
      const isAdmin = ADMIN_ROLES.includes(user.roleCode);

      const messages = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const claimRes = await tx.query<{ id: string; claimant_id: string }>(
            `SELECT id, claimant_id FROM claims WHERE id = $1`,
            [claimId]
          );
          const claim = claimRes.rows[0];
          if (!claim) {
            throw new HttpError(403, 'Forbidden or claim not accessible');
          }
          if (!isAdmin && claim.claimant_id !== user.id) {
            throw new HttpError(403, 'Forbidden: Not authorized for this claim thread');
          }

          const msgRes = await tx.query<{
            id: string;
            claim_id: string;
            sender_user_id: string;
            sender_name: string;
            sender_role_code: RoleCode;
            message_body: string;
            is_read: boolean;
            sent_at: string;
          }>(
            `SELECT pm.id, pm.claim_id, pm.sender_user_id,
                    app_display_name(pm.sender_user_id) AS sender_name,
                    app_user_role_code(pm.sender_user_id) AS sender_role_code,
                    pm.message_body, pm.is_read, pm.sent_at::text
             FROM private_messages pm
             WHERE pm.claim_id = $1
             ORDER BY pm.sent_at ASC`,
            [claimId]
          );

          // Mark messages from other party as read
          await tx.query(
            `UPDATE private_messages SET is_read = TRUE
             WHERE claim_id = $1 AND sender_user_id != $2 AND is_read = FALSE`,
            [claimId, user.id]
          );

          return msgRes.rows.map((m) => ({
            id: m.id,
            claimId: m.claim_id,
            senderUserId: m.sender_user_id,
            senderName: m.sender_name,
            senderRoleCode: m.sender_role_code,
            messageBody: m.message_body,
            isRead: m.is_read,
            sentAt: m.sent_at,
          }));
        }
      );

      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/messages', async (req, res, next) => {
    try {
      const user = req.user!;
      const claimId = String(req.params.id);
      const body = sendMessageSchema.parse(req.body);
      const isAdmin = ADMIN_ROLES.includes(user.roleCode);

      const saved = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const claimRes = await tx.query<{
            id: string;
            claim_ref: string;
            claimant_id: string;
          }>(
            `SELECT id, claim_ref, claimant_id FROM claims WHERE id = $1`,
            [claimId]
          );
          const claim = claimRes.rows[0];
          if (!claim) {
            throw new HttpError(403, 'Forbidden or claim not accessible');
          }
          if (!isAdmin && claim.claimant_id !== user.id) {
            throw new HttpError(403, 'Forbidden: Not authorized for this claim thread');
          }

          const msgRes = await tx.query<{
            id: string;
            claim_id: string;
            sender_user_id: string;
            message_body: string;
            is_read: boolean;
            sent_at: string;
          }>(
            `INSERT INTO private_messages (claim_id, sender_user_id, message_body)
             VALUES ($1, $2, $3)
             RETURNING id, claim_id, sender_user_id, message_body, is_read, sent_at::text`,
            [claimId, user.id, body.messageBody]
          );
          const msg = msgRes.rows[0]!;

          if (isAdmin) {
            await tx.query(
              `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
               VALUES ($1, $2, $3, 'CLAIM', $4)`,
              [
                claim.claimant_id,
                `Message from BIET Admin on ${claim.claim_ref}`,
                body.messageBody.slice(0, 140),
                claim.id,
              ]
            );
          }

          return { msg, claimRef: claim.claim_ref };
        }
      );

      if (!isAdmin) {
        await db.withContext({ roleCode: 'SYSTEM_OWNER' }, async (tx) => {
          const admins = await tx.query<{ id: string }>(
            `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
             WHERE r.code IN ('ADMIN', 'SYSTEM_OWNER') AND u.status = 'ACTIVE'`
          );
          for (const adm of admins.rows) {
            await tx.query(
              `INSERT INTO notifications (user_id, title, body, related_entity_type, related_entity_id)
               VALUES ($1, $2, $3, 'CLAIM', $4)`,
              [
                adm.id,
                `Claimant reply on ${saved.claimRef}`,
                body.messageBody.slice(0, 140),
                claimId,
              ]
            );
          }
        });
      }

      res.status(201).json({
        message: {
          id: saved.msg.id,
          claimId: saved.msg.claim_id,
          senderUserId: saved.msg.sender_user_id,
          senderName: user.fullName,
          senderRoleCode: user.roleCode,
          messageBody: saved.msg.message_body,
          isRead: saved.msg.is_read,
          sentAt: saved.msg.sent_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
