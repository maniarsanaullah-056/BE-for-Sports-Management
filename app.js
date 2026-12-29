import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { authRouter } from './src/routes/auth.js';
import { adminCatalogRouter, publicCatalogRouter } from './src/routes/catalog.js';
import { reportsRouter } from './src/routes/reports.js';
import { publicInboxRouter,adminInboxRouter } from './src/routes/inbox.js';
import { financeRouter } from './src/routes/finance.js';
import { operationsRouter } from './src/routes/operations.js';
import { publicBookingRouter } from './src/routes/bookings.js';
import { uploadsRouter } from './src/routes/uploads.js';
import { requireOrigin, rejectMongoOperators } from './src/middlewares/security.js';
import { requireAdmin } from './src/middlewares/auth.js';
import { ApiError, ok, errorHandler } from './src/utils/http.js';

export function createApp({ config, auth, checkDatabase, catalog, uploader, bookings, operations, finance, inbox, reports }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: (origin, done) => done(null, !origin || config.origins.includes(origin)), credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type'] }));
  app.use(express.json({ limit: '64kb' }), cookieParser(), rejectMongoOperators);
  app.use('/api/v1', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/v1/health/live', (_req, res) => ok(res, { status: 'ok' }));
  app.get('/api/v1/health', async (_req, res) => {
    try { if (await checkDatabase()) return ok(res, { status: 'ok', database: 'ready' }); }
    catch { /* No database credentials or topology are sent to callers. */ }
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is not ready.');
  });
  app.use('/api/v1/auth', authRouter(auth, config));
  if (inbox) app.use('/api/v1/public', publicInboxRouter(inbox));
  if (bookings) app.use('/api/v1/public', publicBookingRouter(bookings));
  if (catalog) app.use('/api/v1/public', publicCatalogRouter(catalog));
  app.use('/api/v1/admin', requireOrigin(config.origins), requireAdmin(auth));
  if (reports) app.use('/api/v1/admin', reportsRouter(reports));
  if (inbox) app.use('/api/v1/admin', adminInboxRouter(inbox));
  if (finance) app.use('/api/v1/admin', financeRouter(finance));
  if (operations) app.use('/api/v1/admin', operationsRouter(operations,bookings));
  if (catalog) app.use('/api/v1/admin', adminCatalogRouter(catalog));
  if (catalog && uploader) app.use('/api/v1/admin', uploadsRouter(uploader,catalog));
  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Route not found.')));
  app.use(errorHandler);
  return app;
}
