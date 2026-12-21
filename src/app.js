import express from 'express';
import helmet from 'helmet';

export function createApp({ checkDatabase = async () => false, authRouter } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/health', async (_req, res) => {
    try {
      if (await checkDatabase()) return res.json({ status: 'ok', database: 'ready' });
    } catch {
      // Readiness must not expose connection strings, topology or error details.
    }
    return res.status(503).json({ status: 'unavailable', database: 'not_ready' });
  });
  if (authRouter) app.use('/api', authRouter);
  app.use((_req, res) => res.status(404).json({ message: 'Route not found.' }));
  app.use((_err, _req, res, next) => {
    if (res.headersSent) return next(_err);
    return res.status(500).json({ message: 'Internal server error.' });
  });
  return app;
}
