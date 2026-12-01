import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seedDatabase } from '../db/seed.js';

describe('Phase 3 — Admin Dashboard, Physical Receipt, Storage Moves & Manual Registration', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let studentCookie: string[];
  let adminCookie: string[];

  beforeAll(async () => {
    db = await createDatabase({ inMemory: true });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);

    const sLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });
    studentCookie = sLogin.headers['set-cookie'] as unknown as string[];

    const aLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-ADM-001', password: 'Admin@2026!' });
    adminCookie = aLogin.headers['set-cookie'] as unknown as string[];
  });

  afterAll(async () => {
    await db.close();
  });

  it('registers manual walk-in item without an online found report and appends history & audit log', async () => {
    const manualRes = await request(app)
      .post('/api/v1/admin/items/manual')
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00001',
        itemName: 'Silver Parker Fountain Pen',
        categoryId: 7,
        publicDescription: 'Silver metallic pen found in Seminar Hall row 4',
        foundLocationId: 4,
        storageLocationId: 1,
        isPublicListed: true,
        depositorName: 'Campus Security Guard',
        privateClues: [
          { clueLabel: 'Nib Engraving', clueDetail: 'Fine nib with small blue ink mark on cap' },
        ],
      });

    expect(manualRes.status).toBe(201);
    expect(manualRes.body.item.registrationSource).toBe('ADMIN_MANUAL');
    expect(manualRes.body.item.custodyStatus).toBe('RECEIVED_BY_ADMIN');

    const detailRes = await request(app)
      .get(`/api/v1/admin/items/${manualRes.body.item.id}/detail`)
      .set('Cookie', adminCookie);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.item.foundReportId).toBeNull();
    expect(detailRes.body.privateClues).toHaveLength(1);
    expect(detailRes.body.custodyHistory).toHaveLength(1);
    expect(detailRes.body.custodyHistory[0].eventType).toBe('MANUAL_ADMIN_REGISTRATION');
  });

  it('confirms physical receipt of online found report and records storage moves in custody_history', async () => {
    const foundRes = await request(app)
      .post('/api/v1/reports/found')
      .set('Cookie', studentCookie)
      .send({
        itemName: 'Sandisk 64GB USB Pendrive',
        categoryId: 1,
        description: 'Black and red sliding USB drive found in CSE Lab 2',
        foundLocationId: 2,
        foundAt: '2026-12-01T10:15:00Z',
      });
    expect(foundRes.status).toBe(201);
    const itemId = foundRes.body.item.id;

    // Student cannot confirm receipt
    const forbidden = await request(app)
      .post(`/api/v1/admin/items/${itemId}/confirm-receipt`)
      .set('Cookie', studentCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00002',
        storageLocationId: 1,
      });
    expect(forbidden.status).toBe(403);

    // Admin confirms physical receipt
    const receiptRes = await request(app)
      .post(`/api/v1/admin/items/${itemId}/confirm-receipt`)
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00002',
        storageLocationId: 1,
        depositorName: 'Aarav Kulkarni',
        internalNotes: 'Verified working USB exterior',
        privateClues: [
          { clueLabel: 'Keyring Tag', clueDetail: 'Has tiny green thread tied on loop' },
        ],
      });
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.custodyStatus).toBe('RECEIVED_BY_ADMIN');

    // Admin moves storage bin
    const moveRes = await request(app)
      .patch(`/api/v1/admin/items/${itemId}/storage`)
      .set('Cookie', adminCookie)
      .send({
        storageLocationId: 5,
        notes: 'Moved to Locked Vault 1 for safekeeping',
      });
    expect(moveRes.status).toBe(200);

    // Verify chronological custody history
    const detailRes = await request(app)
      .get(`/api/v1/admin/items/${itemId}/detail`)
      .set('Cookie', adminCookie);
    expect(detailRes.status).toBe(200);
    const eventTypes = detailRes.body.custodyHistory.map(
      (h: { eventType: string }) => h.eventType
    );
    expect(eventTypes).toEqual([
      'ONLINE_FOUND_REPORT_CREATED',
      'PHYSICAL_RECEIPT_CONFIRMED',
      'STORAGE_LOCATION_MOVED',
    ]);
  });
});
