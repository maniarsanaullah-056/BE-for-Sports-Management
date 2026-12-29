import { once } from 'node:events';
import { readConfig } from './src/config/env.js';
import { connectDatabase } from './src/config/database.js';
import { initModels } from './src/models/index.js';
import { createAuthService } from './src/services/auth.js';
import { createCatalogService } from './src/services/catalog.js';
import { createReportService } from './src/services/reports.js';
import { createInboxService } from './src/services/inbox.js';
import { createFinanceService } from './src/services/finance.js';
import { createOperationsService } from './src/services/operations.js';
import { startPendingExpiry } from './src/jobs/pendingExpiry.js';
import { createBookingService } from './src/services/bookings.js';
import { createUploader } from './src/services/uploads.js';
import { createApp } from './app.js';

async function start() {
  const config = readConfig();
  const db = await connectDatabase(config);
  try {
    const models = await initModels(db);
    const auth = await createAuthService(db, models, config);
    const catalog = createCatalogService(db,models);
    const uploader = createUploader();
    const bookings=createBookingService(db,models);
    const operations=createOperationsService(db,models,bookings);
    const finance=createFinanceService(db,models);
    const inbox=createInboxService(db,models);
    const reports=createReportService(models);
    const app = createApp({ config, auth, catalog, uploader, bookings, operations, finance, inbox, reports, checkDatabase: async () =>
      db.readyState === 1 && (await db.db.command({ ping: 1 })).ok === 1 });
    const server = app.listen(config.port, config.host);
    await once(server, 'listening');
    console.log('Sports API listening on port ' + config.port);
    const stopExpiry=startPendingExpiry(operations);
    let stopping = false;
    async function stop() {
      if (stopping) return;
      stopping = true;
      stopExpiry();
      const force = setTimeout(() => server.closeAllConnections(), 5000);
      force.unref();
      await new Promise(resolve => server.close(resolve));
      clearTimeout(force);
      await db.close();
    }
    process.on('SIGINT', () => stop().catch(() => { process.exitCode = 1; }));
    process.on('SIGTERM', () => stop().catch(() => { process.exitCode = 1; }));
  } catch {
    await db.close().catch(() => {});
    throw new Error('Server startup failed. Check database indexes and server port.');
  }
}
start().catch(error => { console.error(error.message); process.exitCode = 1; });
