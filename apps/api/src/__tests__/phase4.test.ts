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

describe('Phase 4 — Claims, Private Clues, Signed Evidence & Messaging Isolation', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let student1Cookie: string[];
  let student2Cookie: string[];
  let adminCookie: string[];
  let tempUploadDir: string;

  beforeAll(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'biet-p4-uploads-'));
    env.uploadDir = tempUploadDir;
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
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('approves claim for in-person verification without marking item RETURNED, and blocks other students from evidence/messages', async () => {
    // 1. Admin registers a physical item with a private clue
    const manualRes = await request(app)
      .post('/api/v1/admin/items/manual')
      .set('Cookie', adminCookie)
      .send({
        physicalItemId: 'BIET-PHY-2026-00010',
        itemName: 'Dell 65W USB-C Laptop Charger',
        categoryId: 1,
        publicDescription: 'Black USB-C laptop power adapter found in Library Reading Hall',
        foundLocationId: 3,
        storageLocationId: 1,
        isPublicListed: true,
        privateClues: [
          { clueLabel: 'Serial Tag', clueDetail: 'Blue tape with initials AK on adapter brick' },
        ],
      });
    expect(manualRes.status).toBe(201);
    const itemId = manualRes.body.item.id;

    // 2. Student 1 uploads private PDF invoice evidence
    const pdfBuf = Buffer.from('%PDF-1.4\n%BIET Purchase Receipt\n%%EOF');
    const upRes = await request(app)
      .post('/api/v1/uploads')
      .set('Cookie', student1Cookie)
      .field('kind', 'CLAIM_EVIDENCE')
      .field('entityType', 'CLAIM')
      .attach('file', pdfBuf, 'invoice.pdf');
    expect(upRes.status).toBe(201);
    expect(upRes.body.visibility).toBe('PRIVATE_ADMIN');
    expect(upRes.body.publicUrl).toBeNull();
    const evFileId = upRes.body.fileId;

    // Public asset endpoint must NOT serve PRIVATE_ADMIN evidence
    const pubAttempt = await request(app).get(`/api/v1/files/${evFileId}/public`);
    expect(pubAttempt.status).toBe(404);

    // 3. Student 1 submits ownership claim
    const claimRes = await request(app)
      .post('/api/v1/claims')
      .set('Cookie', student1Cookie)
      .send({
        itemId,
        ownershipExplanation: 'I left my Dell XPS charger in the Central Library reading hall on table 5.',
        privateCluesProvided: 'There is blue tape on the brick with AK initials',
        evidenceFileIds: [evFileId],
      });
    expect(claimRes.status).toBe(201);
    expect(claimRes.body.claim.claimRef).toMatch(/^CLM-\d{4}-\d{5}$/);
    const claimId = claimRes.body.claim.id;

    // 4. Student 2 CANNOT view Student 1's claim, messages, or evidence
    const s2Claims = await request(app)
      .get('/api/v1/claims/my')
      .set('Cookie', student2Cookie);
    expect(s2Claims.status).toBe(200);
    expect(s2Claims.body.claims).toHaveLength(0);

    const s2MsgRead = await request(app)
      .get(`/api/v1/claims/${claimId}/messages`)
      .set('Cookie', student2Cookie);
    expect(s2MsgRead.status).toBe(403);

    const s2MsgSend = await request(app)
      .post(`/api/v1/claims/${claimId}/messages`)
      .set('Cookie', student2Cookie)
      .send({ messageBody: 'Trying to snoop' });
    expect(s2MsgSend.status).toBe(403);

    // 5. Admin inspects split view and gets signed URL for evidence
    const adminClaimDetail = await request(app)
      .get(`/api/v1/admin/claims/${claimId}`)
      .set('Cookie', adminCookie);
    expect(adminClaimDetail.status).toBe(200);
    expect(adminClaimDetail.body.adminPrivateClues[0].clueDetail).toContain('Blue tape');
    const adminSignedUrl = adminClaimDetail.body.evidenceFiles[0].signedUrl;

    const evFetch = await request(app).get(adminSignedUrl).set('Cookie', adminCookie);
    expect(evFetch.status).toBe(200);
    expect(evFetch.headers['content-type']).toContain('application/pdf');

    // Student 2 cannot even use Admin's signed URL (bound to userId + ownership!)
    const s2EvFetch = await request(app).get(adminSignedUrl).set('Cookie', student2Cookie);
    expect(s2EvFetch.status).toBe(403);

    // 6. Admin rejects empty rejection reason, then approves for in-person verification
    const badReject = await request(app)
      .post(`/api/v1/admin/claims/${claimId}/review`)
      .set('Cookie', adminCookie)
      .send({ action: 'REJECT', rejectionReason: 'no' });
    expect(badReject.status).toBe(400);

    const approveRes = await request(app)
      .post(`/api/v1/admin/claims/${claimId}/review`)
      .set('Cookie', adminCookie)
      .send({
        action: 'APPROVE_FOR_VERIFICATION',
        readyStatus: 'VERIFICATION_PENDING',
        messageToClaimant: 'Please bring your BIET student ID card to Admin Office between 10 AM and 4 PM.',
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.claimStatus).toBe('VERIFICATION_PENDING');
    // HARD INVARIANT: Online approval NEVER sets custody_status = 'RETURNED'
    expect(approveRes.body.custodyStatus).toBe('READY_FOR_COLLECTION');
    expect(approveRes.body.custodyStatus).not.toBe('RETURNED');

    // 7. Student 1 can view private message thread
    const s1Msgs = await request(app)
      .get(`/api/v1/claims/${claimId}/messages`)
      .set('Cookie', student1Cookie);
    expect(s1Msgs.status).toBe(200);
    expect(s1Msgs.body.messages.length).toBeGreaterThanOrEqual(1);
  });
});
