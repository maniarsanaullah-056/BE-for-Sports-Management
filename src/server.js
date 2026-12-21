import { once } from 'node:events';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { openDatabase } from './db.js';
import { initAuthModels } from './auth/models.js';
import { createAuthService } from './auth/service.js';
import { makeAuthRouter } from './auth/routes.js';
import { initCatalogModels } from './catalog/models.js';
import { createCatalogService } from './catalog/service.js';
import { installCatalogRoutes } from './catalog/routes.js';
import { initBookingModels } from './booking/models.js';
import { createBookingService } from './booking/service.js';
import { installBookingRoutes } from './booking/routes.js';
import { initPaymentModel } from './payments/models.js';
import { createPaymentService } from './payments/service.js';
import { installPaymentRoutes } from './payments/routes.js';

async function start() {
  const config = readConfig();
  const db = await openDatabase(config);
  let authRouter;
  try {
    const models = await initAuthModels(db);
    const catalogModels = await initCatalogModels(db);
    const catalog = createCatalogService(catalogModels, models);
    const bookingModels = await initBookingModels(db);
    const bookings = createBookingService(db, bookingModels, catalogModels, models, config);
    const payments = createPaymentService(db, bookingModels.Booking, await initPaymentModel(db));
    authRouter = makeAuthRouter(await createAuthService(db, models), config, (router, guards) => {
      installCatalogRoutes(router, guards, catalog);
      installBookingRoutes(router, guards, bookings);
      installPaymentRoutes(router, guards, payments);
    });
  } catch {
    await db.close().catch(() => {});
    throw new Error('Authentication storage could not be initialized.');
  }
  const app = createApp({ authRouter, checkDatabase: async () =>
    db.readyState === 1 && (await db.db.command({ ping: 1 }, { timeoutMS: 2000 })).ok === 1
  });
  db.on('error', () => console.error('MongoDB connection error.'));
  const server = app.listen(config.port, config.host);
  try {
    await once(server, 'listening');
  } catch (error) {
    await db.close().catch(() => {});
    throw error;
  }
  console.log(`Sports Management API listening at http://${config.host}:${config.port}`);
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => server.closeAllConnections(), 5000);
    force.unref();
    await new Promise(resolve => server.close(resolve));
    clearTimeout(force);
    try { await db.close(); } catch { process.exitCode = 1; }
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
start().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? 'API port already in use.' : error.message);
  process.exitCode = 1;
});
