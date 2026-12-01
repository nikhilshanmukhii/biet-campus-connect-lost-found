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

describe('Phase 2 — Reporting, Browse, Duplicates & Upload Validation', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let studentCookie: string[];
  let tempUploadDir: string;

  beforeAll(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'biet-p2-uploads-'));
    env.uploadDir = tempUploadDir;
    db = await createDatabase({ inMemory: true });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });
    studentCookie = loginRes.headers['set-cookie'] as unknown as string[];
  });

  afterAll(async () => {
    await db.close();
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  it('creates a found report with custody_status AWAITING_DEPOSIT and LST/FND unique refs', async () => {
    const lostRes = await request(app)
      .post('/api/v1/reports/lost')
      .set('Cookie', studentCookie)
      .send({
        itemName: 'Casio fx-991EX Scientific Calculator',
        categoryId: 1,
        description: 'Black scientific calculator with slight scratch near solar panel',
        distinctiveDetails: 'Initials AK etched inside battery cover',
        lastSeenLocationId: 3,
        lostAt: '2026-12-01T09:30:00Z',
      });

    expect(lostRes.status).toBe(201);
    expect(lostRes.body.report.reportRef).toMatch(/^LST-\d{4}-\d{5}$/);

    const foundRes = await request(app)
      .post('/api/v1/reports/found')
      .set('Cookie', studentCookie)
      .send({
        itemName: 'Blue Milton Thermosteel Water Bottle',
        categoryId: 6,
        description: '1 litre navy blue bottle found near Main Block steps',
        foundLocationId: 1,
        foundAt: '2026-12-01T11:00:00Z',
      });

    expect(foundRes.status).toBe(201);
    expect(foundRes.body.foundReport.reportRef).toMatch(/^FND-\d{4}-\d{5}$/);
    expect(foundRes.body.item.custodyStatus).toBe('AWAITING_DEPOSIT');
    expect(foundRes.body.depositBanner.location).toContain('BIET Administrative Office');
  });

  it('detects potential duplicates non-destructively via pg_trgm similarity', async () => {
    const dupRes = await request(app)
      .post('/api/v1/reports/check-duplicates')
      .set('Cookie', studentCookie)
      .send({
        type: 'LOST',
        itemName: 'Casio fx-991EX Calculator',
        categoryId: 1,
        locationId: 3,
      });

    expect(dupRes.status).toBe(200);
    expect(dupRes.body.matches.length).toBeGreaterThanOrEqual(1);
    expect(dupRes.body.matches[0].itemName).toContain('Casio');
  });

  it('returns zero private clues or reporter PII in public browse DTOs', async () => {
    // Insert a private ownership clue directly as superuser to verify browse never leaks it
    const itemsRes = await db.query<{ id: string }>(`SELECT id FROM items LIMIT 1`);
    const itemId = itemsRes.rows[0]!.id;
    const adminRes = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE institutional_id = 'BIET-ADM-001'`
    );
    await db.query(
      `INSERT INTO private_ownership_clues (item_id, clue_label, clue_detail, created_by)
       VALUES ($1, 'Hidden Sticker', 'SECRET_STICKER_CODE_9988', $2)`,
      [itemId, adminRes.rows[0]!.id]
    );

    const browseRes = await request(app)
      .get('/api/v1/browse?type=ALL')
      .set('Cookie', studentCookie);

    expect(browseRes.status).toBe(200);
    const serialized = JSON.stringify(browseRes.body);
    expect(serialized).not.toContain('SECRET_STICKER_CODE_9988');
    expect(serialized).not.toContain('aarav.4bd22cs001@bietdvg.edu');
    expect(serialized).not.toContain('9845001101');
    expect(serialized).not.toContain('Initials AK etched inside battery cover');
  });

  it('enforces upload validation (magic bytes, extension match, 5MB limit) and serves valid PNGs', async () => {
    // Fake PNG with bad magic bytes
    const fakeRes = await request(app)
      .post('/api/v1/uploads')
      .set('Cookie', studentCookie)
      .field('kind', 'PUBLIC_IMAGE')
      .attach('file', Buffer.from('not-really-a-png'), 'evil.png');

    expect(fakeRes.status).toBe(400);
    expect(fakeRes.body.error).toMatch(/magic-byte|Invalid/i);

    // Oversized >5MB buffer
    const bigBuf = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(5 * 1024 * 1024 + 100),
    ]);
    const bigRes = await request(app)
      .post('/api/v1/uploads')
      .set('Cookie', studentCookie)
      .field('kind', 'PUBLIC_IMAGE')
      .attach('file', bigBuf, 'huge.png');

    expect(bigRes.status).toBe(400);

    // Valid tiny PNG
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const okRes = await request(app)
      .post('/api/v1/uploads')
      .set('Cookie', studentCookie)
      .field('kind', 'PUBLIC_IMAGE')
      .attach('file', validPng, 'bottle.png');

    expect(okRes.status).toBe(201);
    expect(okRes.body.publicUrl).toMatch(/^\/api\/v1\/files\/.+\/public$/);

    const imgGet = await request(app).get(okRes.body.publicUrl);
    expect(imgGet.status).toBe(200);
    expect(imgGet.headers['content-type']).toContain('image/png');
  });
});
