import { once } from 'node:events';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { openDatabase } from './db.js';

async function start() {
  const config = readConfig();
  const db = await openDatabase(config);
  const app = createApp({ checkDatabase: async () =>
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
