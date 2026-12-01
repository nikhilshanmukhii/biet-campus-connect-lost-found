import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seedDatabase } from '../db/seed.js';

describe('Phase 1 — Schema, Seed, Auth & Two-Interface RBAC', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    db = await createDatabase({ inMemory: true });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);
  });

  afterAll(async () => {
    await db.close();
  });

  it('redirects student login to /dashboard and teaching staff login to /dashboard', async () => {
    const studentRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });

    expect(studentRes.status).toBe(200);
    expect(studentRes.body.user.roleCode).toBe('STUDENT');
    expect(studentRes.body.redirectTo).toBe('/dashboard');

    const staffRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'ramesh.babu@bietdvg.edu', password: 'Biet@2026!' });

    expect(staffRes.status).toBe(200);
    expect(staffRes.body.user.roleCode).toBe('TEACHING_STAFF');
    expect(staffRes.body.redirectTo).toBe('/dashboard');
  });

  it('redirects admin and system owner logins to /admin/dashboard', async () => {
    const adminRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-ADM-001', password: 'Admin@2026!' });

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.user.roleCode).toBe('ADMIN');
    expect(adminRes.body.redirectTo).toBe('/admin/dashboard');

    const ownerRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sysowner@bietdvg.edu', password: 'Owner@2026!' });

    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.user.roleCode).toBe('SYSTEM_OWNER');
    expect(ownerRes.body.redirectTo).toBe('/admin/dashboard');
  });

  it('blocks unauthenticated and student/staff access to /api/v1/admin/* with 401/403', async () => {
    const anonRes = await request(app).get('/api/v1/admin/health');
    expect(anonRes.status).toBe(401);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: '4BD22CS001', password: 'Biet@2026!' });
    const studentCookie = loginRes.headers['set-cookie'];

    const forbiddenRes = await request(app)
      .get('/api/v1/admin/health')
      .set('Cookie', studentCookie!);

    expect(forbiddenRes.status).toBe(403);
  });

  it('allows admin access to /api/v1/admin/* and exposes lookups properly', async () => {
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BIET-ADM-001', password: 'Admin@2026!' });
    const adminCookie = adminLogin.headers['set-cookie'];

    const adminHealth = await request(app)
      .get('/api/v1/admin/health')
      .set('Cookie', adminCookie!);
    expect(adminHealth.status).toBe(200);
    expect(adminHealth.body.scope).toBe('ADMIN');

    const adminLookups = await request(app)
      .get('/api/v1/lookups')
      .set('Cookie', adminCookie!);
    expect(adminLookups.status).toBe(200);
    expect(adminLookups.body.categories.length).toBeGreaterThanOrEqual(5);
    expect(adminLookups.body.campusLocations.length).toBeGreaterThanOrEqual(5);
    expect(adminLookups.body.storageLocations.length).toBeGreaterThanOrEqual(3);
  });
});
