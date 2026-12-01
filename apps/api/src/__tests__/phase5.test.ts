import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seedDatabase } from '../db/seed.js';

describe('Phase 5 — In-Person Verification, Handover & PDF Collection Receipt', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let student1Cookie: string[];
  let student2Cookie: string[];
  let adminCookie: string[];

  beforeAll(async () => {
    db = await createDatabase({ inMemory: true });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);

    const s1 = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });
    student1Cookie = s1.headers['set-cookie'] as unknown as string[];

    const s2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22EC042', password: 'Biet@2026!' });
    student2Cookie = s2.headers['set-cookie'] as unknown as string[];

    const adm = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-ADM-001', password: 'Admin@2026!' });
    adminCookie = adm.headers['set-cookie'] as unknown as string[];
  });

  afterAll(async () => {
    await db.close();
  });

  it('transitions item to RETURNED only on physical handover and generates downloadable PDF receipt', async () => {
    const manualRes = await request(app)
      .post('/api/v1/admin/items/manual')
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00050',
        itemName: 'Titan Analog Wristwatch',
        categoryId: 7,
        publicDescription: 'Silver dial wristwatch with dark brown leather strap',
        foundLocationId: 7,
        storageLocationId: 5,
        isPublicListed: true,
        privateClues: [
          { clueLabel: 'Back Case', clueDetail: 'Engraved model T-9041-SL' },
        ],
      });
    const itemId = manualRes.body.item.id;

    const claimRes = await request(app)
      .post('/api/v1/claims')
      .set('Cookie', student1Cookie)
      .send({
        itemId,
        ownershipExplanation: 'I removed my watch near the sports ground pavilion during practice.',
        privateCluesProvided: 'Back case has model T-9041-SL engraved on steel cover',
        evidenceFileIds: [],
      });
    const claimId = claimRes.body.claim.id;

    // Cannot handover before claim approval
    const prematureHandover = await request(app)
      .post('/api/v1/admin/returns/handover')
      .set('Cookie', adminCookie)
      .send({
        claimId,
        recipientIdChecked: '4BD22CS001',
        identityVerified: true,
        ownershipCluesVerified: true,
      });
    expect(prematureHandover.status).toBe(409);

    // Approve for in-person verification -> READY_FOR_COLLECTION
    const approveRes = await request(app)
      .post(`/api/v1/admin/claims/${claimId}/review`)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE_FOR_VERIFICATION' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.custodyStatus).toBe('READY_FOR_COLLECTION');

    // Confirm physical handover -> RETURNED + RCPT-YYYY-NNNNN
    const handoverRes = await request(app)
      .post('/api/v1/admin/returns/handover')
      .set('Cookie', adminCookie)
      .send({
        claimId,
        recipientIdChecked: 'BIET Student ID 4BD22CS001',
        identityVerified: true,
        ownershipCluesVerified: true,
        notes: 'Watch inspected in person and matched back-case engraving.',
      });

    expect(handoverRes.status).toBe(201);
    expect(handoverRes.body.receiptNumber).toMatch(/^RCPT-\d{4}-\d{5}$/);
    expect(handoverRes.body.custodyStatus).toBe('RETURNED');
    expect(handoverRes.body.claimStatus).toBe('COMPLETED_RETURNED');

    const receiptNum = handoverRes.body.receiptNumber;

    // Recipient can download PDF receipt
    const pdfRes = await request(app)
      .get(`/api/v1/receipts/${receiptNum}/pdf`)
      .set('Cookie', student1Cookie);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Other student CANNOT access the receipt
    const s2Pdf = await request(app)
      .get(`/api/v1/receipts/${receiptNum}/pdf`)
      .set('Cookie', student2Cookie);
    expect(s2Pdf.status).toBe(404);
  });
});
