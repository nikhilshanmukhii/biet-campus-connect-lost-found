import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { createDatabase, type AppDatabase } from './client.js';

export async function runMigrations(db: AppDatabase): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(env.migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRes = await db.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations'
  );
  const applied = new Set(appliedRes.rows.map((r) => r.filename));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(env.migrationsDir, file), 'utf8');
    await db.exec(sql);
    await db.query(
      'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING',
      [file]
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const db = await createDatabase();
  try {
    await runMigrations(db);
    console.log('Migrations applied successfully.');
  } finally {
    await db.close();
  }
}
