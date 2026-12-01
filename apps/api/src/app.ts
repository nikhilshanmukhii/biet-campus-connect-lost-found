import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import type { AppDatabase } from './db/client.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/error.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createClaimsRouter } from './routes/claims.js';
import { createItemsRouter } from './routes/items.js';
import { createLookupsRouter } from './routes/lookups.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createReceiptsRouter } from './routes/receipts.js';
import { createReportsRouter } from './routes/reports.js';
import { createUploadsRouter } from './routes/uploads.js';

export function createApp(db: AppDatabase) {
  const app = express();

  app.use(
    cors({
      origin: env.webOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(createAuthMiddleware(db));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, service: 'biet-lost-found-api', dbKind: db.kind });
  });

  app.use('/api/v1/auth', createAuthRouter(db));
  app.use('/api/v1/lookups', createLookupsRouter(db));
  app.use('/api/v1/reports', createReportsRouter(db));
  app.use('/api/v1/claims', createClaimsRouter(db));
  app.use('/api/v1/receipts', createReceiptsRouter(db));
  app.use('/api/v1/notifications', createNotificationsRouter(db));
  app.use('/api/v1', createUploadsRouter(db));
  app.use('/api/v1', createItemsRouter(db));
  app.use('/api/v1/admin', createAdminRouter(db));

  app.use(errorHandler);
  return app;
}
