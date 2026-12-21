import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

const env = { MONGODB_URI: 'mongodb://127.0.0.1:27017', MONGODB_DB_NAME: 'sports_management_test' };

test('requires a MongoDB URI and validates database name and API port', () => {
  assert.throws(() => readConfig({}), /MONGODB_URI/);
  assert.throws(() => readConfig({ ...env, PORT: 'not-a-port' }), /PORT/);
  assert.throws(() => readConfig({ ...env, MONGODB_DB_NAME: 'bad/name' }), /MONGODB_DB_NAME/);
  assert.equal(readConfig(env).port, 5100);
  assert.equal(readConfig(env).dbName, 'sports_management_test');
});

async function withApp(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('health is ready when the database check succeeds', async t => {
  const base = await withApp(t, { checkDatabase: async () => true });
  const res = await fetch(base + '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.deepEqual(await res.json(), { status: 'ok', database: 'ready' });
});

test('database failures return 503 without leaking connection details', async t => {
  const base = await withApp(t, { checkDatabase: async () => { throw new Error('private detail'); } });
  const res = await fetch(base + '/api/health');
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { status: 'unavailable', database: 'not_ready' });
  assert.equal((await fetch(base + '/api/health/live')).status, 200);
  assert.equal((await fetch(base + '/api/missing')).status, 404);
});
