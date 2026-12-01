import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { ADMIN_ROLES, MAX_UPLOAD_SIZE_BYTES } from '@biet/shared';
import type { AppDatabase } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import { verifyFileAccessToken } from '../utils/jwt.js';
import {
  readUploadFile,
  saveValidatedUpload,
  type UploadKind,
} from '../utils/uploads.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_SIZE_BYTES + 1024, // let validator emit clean 400 error if > 5MB
    files: 1,
  },
});

export function createUploadsRouter(db: AppDatabase): Router {
  const router = Router();

  router.post(
    '/uploads',
    requireAuth,
    upload.single('file'),
    async (req, res, next) => {
      try {
        const user = req.user!;
        const file = req.file;
        if (!file) {
          throw new HttpError(400, 'No file provided in multipart field "file"');
        }

        const rawKind = String(req.body?.kind ?? 'PUBLIC_IMAGE');
        const kind: UploadKind =
          rawKind === 'CLAIM_EVIDENCE' ? 'CLAIM_EVIDENCE' : 'PUBLIC_IMAGE';
        const entityTypeRaw = String(
          req.body?.entityType ??
            (kind === 'CLAIM_EVIDENCE' ? 'CLAIM' : 'LOST_REPORT')
        );
        const allowedEntityTypes = [
          'LOST_REPORT',
          'FOUND_REPORT',
          'ITEM',
          'CLAIM',
        ];
        if (!allowedEntityTypes.includes(entityTypeRaw)) {
          throw new HttpError(400, 'Invalid entityType for upload');
        }

        const saved = await saveValidatedUpload({
          buffer: file.buffer,
          originalFilename: file.originalname,
          declaredMimeType: file.mimetype,
          kind,
        });

        const placeholderEntityId = crypto.randomUUID();

        await db.withContext(
          { userId: user.id, roleCode: user.roleCode },
          async (tx) => {
            await tx.query(
              `INSERT INTO evidence_files (
                 id, owner_user_id, entity_type, entity_id, storage_key,
                 original_filename, mime_type, size_bytes, visibility, scan_status
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CLEAN')`,
              [
                saved.id,
                user.id,
                entityTypeRaw,
                placeholderEntityId,
                saved.storageKey,
                file.originalname.slice(0, 255),
                saved.mimeType,
                saved.sizeBytes,
                saved.visibility,
              ]
            );
          }
        );

        res.status(201).json({
          fileId: saved.id,
          originalFilename: file.originalname,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          visibility: saved.visibility,
          publicUrl:
            saved.visibility === 'PUBLIC_SAFE'
              ? `/api/v1/files/${saved.id}/public`
              : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Public-safe image download (Strictly blocks PRIVATE_ADMIN files)
  router.get('/files/:id/public', async (req, res, next) => {
    try {
      const fileId = req.params.id;
      const row = await db.withContext(
        {
          userId: req.user?.id ?? null,
          roleCode: req.user?.roleCode ?? 'ANONYMOUS',
          publicAsset: true,
        },
        async (tx) => {
          const r = await tx.query<{
            storage_key: string;
            mime_type: string;
            visibility: string;
            scan_status: string;
          }>(
            `SELECT storage_key, mime_type, visibility, scan_status
             FROM evidence_files
             WHERE id = $1`,
            [fileId]
          );
          return r.rows[0] ?? null;
        }
      );

      if (!row || row.visibility !== 'PUBLIC_SAFE' || row.scan_status === 'QUARANTINED') {
        res.status(404).json({ error: 'Public image not found' });
        return;
      }

      const buf = await readUploadFile(row.storage_key);
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  // Short-lived signed URL download for private claim evidence (Owner or Admin only)
  router.get('/files/:id/private', requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const fileId = String(req.params.id);
      const token = String(req.query.token ?? '');

      if (!verifyFileAccessToken(fileId, user.id, token)) {
        res.status(403).json({ error: 'Invalid or expired signed evidence URL' });
        return;
      }

      const row = await db.withContext(
        { userId: user.id, roleCode: user.roleCode },
        async (tx) => {
          const r = await tx.query<{
            owner_user_id: string;
            storage_key: string;
            mime_type: string;
            original_filename: string;
            scan_status: string;
          }>(
            `SELECT owner_user_id, storage_key, mime_type, original_filename, scan_status
             FROM evidence_files
             WHERE id = $1`,
            [fileId]
          );
          return r.rows[0] ?? null;
        }
      );

      if (!row || row.scan_status === 'QUARANTINED') {
        res.status(404).json({ error: 'Evidence file not found' });
        return;
      }

      const isAdmin = ADMIN_ROLES.includes(user.roleCode);
      if (!isAdmin && row.owner_user_id !== user.id) {
        res.status(403).json({ error: 'Forbidden: Not authorized for this evidence file' });
        return;
      }

      const buf = await readUploadFile(row.storage_key);
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${row.original_filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
      );
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
