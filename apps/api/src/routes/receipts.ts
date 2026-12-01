import { Router } from 'express';
import { ADMIN_ROLES } from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { generateCollectionReceiptPdf } from '../utils/pdfReceipt.js';

export function createReceiptsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  async function loadReceiptForUser(
    receiptNumber: string,
    user: NonNullable<Express.Request['user']>
  ) {
    const isAdmin = ADMIN_ROLES.includes(user.roleCode);
    const row = await db.withContext(
      { userId: user.id, roleCode: user.roleCode },
      async (tx) => {
        const res = await tx.query<{
          id: string;
          receipt_number: string;
          item_id: string;
          claim_id: string;
          claim_ref: string;
          physical_item_id: string | null;
          item_name: string;
          category_name: string;
          found_report_ref: string | null;
          verified_by_admin_id: string;
          verified_by_admin_name: string;
          recipient_user_id: string;
          recipient_name: string;
          recipient_institutional_id: string;
          recipient_id_checked: string;
          verification_outcome: 'VERIFIED';
          handed_over_at: string;
          notes: string | null;
        }>(
          `SELECT cr.id, cr.receipt_number, cr.item_id, cr.claim_id, cl.claim_ref,
                  i.physical_item_id, i.item_name, cat.name AS category_name,
                  fr.report_ref AS found_report_ref,
                  cr.verified_by_admin_id, app_display_name(cr.verified_by_admin_id) AS verified_by_admin_name,
                  cr.recipient_user_id, app_display_name(cr.recipient_user_id) AS recipient_name,
                  (SELECT institutional_id FROM users WHERE id = cr.recipient_user_id) AS recipient_institutional_id,
                  cr.recipient_id_checked, cr.verification_outcome, cr.handed_over_at::text, cr.notes
           FROM collection_records cr
           JOIN claims cl ON cl.id = cr.claim_id
           JOIN items i ON i.id = cr.item_id
           JOIN categories cat ON cat.id = i.category_id
           LEFT JOIN found_reports fr ON fr.id = i.found_report_id
           WHERE cr.receipt_number = $1`,
          [receiptNumber]
        );
        return res.rows[0] ?? null;
      }
    );

    if (!row) {
      throw new HttpError(404, 'Collection receipt not found or access denied');
    }
    if (!isAdmin && row.recipient_user_id !== user.id) {
      throw new HttpError(403, 'Forbidden: Not authorized to view this receipt');
    }

    return {
      id: row.id,
      receiptNumber: row.receipt_number,
      itemId: row.item_id,
      claimId: row.claim_id,
      claimRef: row.claim_ref,
      physicalItemId: row.physical_item_id,
      itemName: row.item_name,
      categoryName: row.category_name,
      foundReportRef: row.found_report_ref,
      verifiedByAdminId: row.verified_by_admin_id,
      verifiedByAdminName: row.verified_by_admin_name,
      recipientUserId: row.recipient_user_id,
      recipientName: row.recipient_name,
      recipientInstitutionalId: row.recipient_institutional_id,
      recipientIdChecked: row.recipient_id_checked,
      verificationOutcome: row.verification_outcome,
      handedOverAt: row.handed_over_at,
      notes: row.notes,
    };
  }

  router.get('/:receiptNumber', async (req, res, next) => {
    try {
      const receipt = await loadReceiptForUser(
        String(req.params.receiptNumber),
        req.user!
      );
      res.json({ receipt });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:receiptNumber/pdf', async (req, res, next) => {
    try {
      const receipt = await loadReceiptForUser(
        String(req.params.receiptNumber),
        req.user!
      );
      const pdfBuf = await generateCollectionReceiptPdf(receipt);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="BIET-Receipt-${receipt.receiptNumber}.pdf"`
      );
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
