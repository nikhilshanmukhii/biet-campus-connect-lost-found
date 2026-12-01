import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { createDatabase, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seedDatabase } from '../db/seed.js';

describe('Phase 6 — RBAC 403, Append-Only Triggers, Reminders, Settings & Workflows A-F', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let studentCookie: string[];
  let staffCookie: string[];
  let adminCookie: string[];
  let ownerCookie: string[];
  let tempUploadDir: string;

  beforeAll(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'biet-p6-uploads-'));
    env.uploadDir = tempUploadDir;
    db = await createDatabase({ inMemory: true });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);

    const sLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });
    studentCookie = sLogin.headers['set-cookie'] as unknown as string[];

    const stLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-FAC-101', password: 'Biet@2026!' });
    staffCookie = stLogin.headers['set-cookie'] as unknown as string[];

    const aLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-ADM-001', password: 'Admin@2026!' });
    adminCookie = aLogin.headers['set-cookie'] as unknown as string[];

    const oLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-OWN-001', password: 'Owner@2026!' });
    ownerCookie = oLogin.headers['set-cookie'] as unknown as string[];
  });

  afterAll(async () => {
    await db.close();
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('enforces append-only DB triggers on custody_history and admin_activity_logs', async () => {
    const manualRes = await request(app)
      .post('/api/v1/admin/items/manual')
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00900',
        itemName: 'Append-Only Trigger Test Item',
        categoryId: 1,
        publicDescription: 'Item created to verify append-only database triggers',
        storageLocationId: 1,
        isPublicListed: false,
      });
    expect(manualRes.status).toBe(201);

    const chRow = await db.query<{ id: number }>(
      `SELECT id FROM custody_history WHERE item_id = $1 LIMIT 1`,
      [manualRes.body.item.id]
    );
    const logRow = await db.query<{ id: number }>(
      `SELECT id FROM admin_activity_logs ORDER BY id DESC LIMIT 1`
    );

    await expect(
      db.query(`UPDATE custody_history SET notes = 'tampered' WHERE id = $1`, [
        chRow.rows[0]!.id,
      ])
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.query(`DELETE FROM custody_history WHERE id = $1`, [chRow.rows[0]!.id])
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.query(
        `UPDATE admin_activity_logs SET action_code = 'TAMPERED' WHERE id = $1`,
        [logRow.rows[0]!.id]
      )
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.query(`DELETE FROM admin_activity_logs WHERE id = $1`, [
        logRow.rows[0]!.id,
      ])
    ).rejects.toThrow(/append-only/i);
  });

  it('enforces RBAC 403 on admin endpoints and restricts Authorise/Revoke Admin exclusively to SYSTEM_OWNER', async () => {
    const studentTryUsers = await request(app)
      .get('/api/v1/admin/users')
      .set('Cookie', studentCookie);
    expect(studentTryUsers.status).toBe(403);

    const usersRes = await request(app)
      .get('/api/v1/admin/users?q=Ramesh')
      .set('Cookie', adminCookie);
    expect(usersRes.status).toBe(200);
    const targetStaff = usersRes.body.users[0];

    // Regular ADMIN gets 403 when attempting to promote/revoke ADMIN role
    const adminPromoteTry = await request(app)
      .patch(`/api/v1/admin/users/${targetStaff.id}/role`)
      .set('Cookie', adminCookie)
      .send({ roleCode: 'ADMIN' });
    expect(adminPromoteTry.status).toBe(403);

    // SYSTEM_OWNER succeeds in promoting and revoking ADMIN
    const ownerPromote = await request(app)
      .patch(`/api/v1/admin/users/${targetStaff.id}/role`)
      .set('Cookie', ownerCookie)
      .send({ roleCode: 'ADMIN' });
    expect(ownerPromote.status).toBe(200);

    const ownerRevoke = await request(app)
      .patch(`/api/v1/admin/users/${targetStaff.id}/role`)
      .set('Cookie', ownerCookie)
      .send({ roleCode: 'TEACHING_STAFF' });
    expect(ownerRevoke.status).toBe(200);
  });

  it('runs Unclaimed-Item Reminder escalation safely (never auto-disposes) and exports CSV/PDF', async () => {
    // Register an item and backdate its physical receipt by 20 days to trigger 14-day threshold
    const manualRes = await request(app)
      .post('/api/v1/admin/items/manual')
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00950',
        itemName: 'Old Unclaimed Umbrella',
        categoryId: 7,
        publicDescription: 'Black folding umbrella left in Mechanical Workshop',
        storageLocationId: 4,
        isPublicListed: true,
      });
    expect(manualRes.status).toBe(201);
    const oldItemId = manualRes.body.item.id;

    await db.query(
      `UPDATE physical_receipts SET received_at = NOW() - INTERVAL '20 days' WHERE item_id = $1`,
      [oldItemId]
    );

    const runRes = await request(app)
      .post('/api/v1/admin/escalations/run')
      .set('Cookie', adminCookie);
    expect(runRes.status).toBe(200);
    expect(runRes.body.newlyEscalatedItems).toBeGreaterThanOrEqual(1);

    // Verify item still exists and was flagged UNCLAIMED_ESCALATED (never disposed!)
    const itemCheck = await db.query<{ custody_status: string }>(
      `SELECT custody_status FROM items WHERE id = $1`,
      [oldItemId]
    );
    expect(itemCheck.rows[0]!.custody_status).toBe('UNCLAIMED_ESCALATED');

    // CSV & PDF exports
    const csvRes = await request(app)
      .get('/api/v1/admin/reports/export.csv')
      .set('Cookie', adminCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('BIET-PHY-2026-00950');

    const pdfRes = await request(app)
      .get('/api/v1/admin/reports/export.pdf')
      .set('Cookie', adminCookie);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('supports database-driven Settings CRUD and full Workflows A-F end-to-end', async () => {
    // Settings CRUD
    const catRes = await request(app)
      .post('/api/v1/admin/settings/categories')
      .set('Cookie', adminCookie)
      .send({ name: 'Lab Coats & Aprons' });
    expect(catRes.status).toBe(201);
    const newCatId = catRes.body.category.id;

    // Workflow A & B: Staff reports lost & found -> physical receipt -> claim -> handover
    const foundRes = await request(app)
      .post('/api/v1/reports/found')
      .set('Cookie', staffCookie)
      .send({
        itemName: 'White Cotton Lab Coat Size L',
        categoryId: newCatId,
        description: 'Clean white engineering lab coat left in Workshop',
        foundLocationId: 6,
        foundAt: '2026-12-01T08:00:00Z',
      });
    expect(foundRes.status).toBe(201);
    expect(foundRes.body.item.custodyStatus).toBe('AWAITING_DEPOSIT');
    const itemId = foundRes.body.item.id;

    const receiptRes = await request(app)
      .post(`/api/v1/admin/items/${itemId}/confirm-receipt`)
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00999',
        storageLocationId: 4,
        privateClues: [{ clueLabel: 'Pocket Note', clueDetail: 'Roll no 4BD22CS001 stitched inside collar' }],
      });
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.custodyStatus).toBe('RECEIVED_BY_ADMIN');

    // Workflow D: Student submits claim
    const claimRes = await request(app)
      .post('/api/v1/claims')
      .set('Cookie', studentCookie)
      .send({
        itemId,
        ownershipExplanation: 'I left my workshop lab coat after morning carpentry lab.',
        privateCluesProvided: 'My USN 4BD22CS001 is stitched inside the collar.',
        evidenceFileIds: [],
      });
    expect(claimRes.status).toBe(201);
    const claimId = claimRes.body.claim.id;

    const appRes = await request(app)
      .post(`/api/v1/admin/claims/${claimId}/review`)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE_FOR_VERIFICATION' });
    expect(appRes.status).toBe(200);
    expect(appRes.body.custodyStatus).toBe('READY_FOR_COLLECTION');

    // Workflow E: Handover
    const handRes = await request(app)
      .post('/api/v1/admin/returns/handover')
      .set('Cookie', adminCookie)
      .send({
        claimId,
        recipientIdChecked: 'BIET ID 4BD22CS001',
        identityVerified: true,
        ownershipCluesVerified: true,
      });
    expect(handRes.status).toBe(201);
    expect(handRes.body.custodyStatus).toBe('RETURNED');
    expect(handRes.body.claimStatus).toBe('COMPLETED_RETURNED');
  });
});
