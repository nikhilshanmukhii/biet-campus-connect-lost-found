import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const apiRoot = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(apiRoot, '..', '..');

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  pgliteDataDir: process.env.PGLITE_DATA_DIR ?? path.join(apiRoot, 'data', 'pgdata'),
  jwtSecret:
    process.env.JWT_SECRET ??
    'biet-campus-connect-dev-secret-change-in-production-2026',
  fileSignSecret:
    process.env.FILE_SIGN_SECRET ??
    'biet-file-signing-dev-secret-change-in-production-2026',
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  uploadDir: process.env.UPLOAD_DIR ?? path.join(apiRoot, 'uploads'),
  migrationsDir: path.join(repoRoot, 'db', 'migrations'),
};
