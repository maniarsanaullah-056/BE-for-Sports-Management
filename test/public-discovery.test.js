import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { makeAuthRouter } from '../src/auth/routes.js';
import { openDatabase } from '../src/db.js';
import { initAuthModels } from '../src/auth/models.js';
import { initCatalogModels } from '../src/catalog/models.js';
import { directoryPipeline, discoverVenues } from '../src/catalog/discovery.js';
import { createCatalogService } from '../src/catalog/service.js';
import { installCatalogRoutes } from '../src/catalog/routes.js';

async function start(t, catalog, consume = async () => ({ allowed: true })) {
  const auth = {
    consume,
    session: async cookie => cookie === 'owner' ? { role: 'owner', tenantId: 'tenant' } : null
  };
  const router = makeAuthRouter(auth, {}, (r, g) => installCatalogRoutes(r, g, catalog));
  const server = createApp({ authRouter: router }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port + '/api';
}

test('public discovery takes no turf code, supports empty results, rejects invalid queries and enforces rate limiting', async t => {
  const calls = [];
  let allow = true;
  const root = await start(t, { discovery: async input => {
    calls.push(input);
    return { venues: [], nextCursor: null };
  } }, async key => {
    assert.match(key, /^directory-ip:/);
    return { allowed: allow, retryAfter: 60 };
  });
  assert.deepEqual(await (await fetch(root + '/public/discovery')).json(), { venues: [], nextCursor: null });
  const params = new URLSearchParams({ q: ' Clifton ', type: 'indoor', cursor: '6498690fb283a690057cd111' });
  assert.equal((await fetch(root + '/public/discovery?' + params)).status, 200);
  assert.deepEqual(calls[1], { q: 'Clifton', type: 'indoor', cursor: '6498690fb283a690057cd111' });
  assert.equal((await fetch(root + '/public/discovery?cursor=bad')).status, 400);
  assert.equal((await fetch(root + '/public/discovery?type=private')).status, 400);
  assert.equal((await fetch(root + '/public/discovery?tenantId=other')).status, 400);
  allow = false;
  assert.equal((await fetch(root + '/public/discovery')).status, 429);
  assert.equal(calls.length, 2);
});

test('query pipeline requires an explicit listing and both active joins; cursor points at last returned row', async () => {
  const Business = { collection: { name: 'businesses' } }, Space = { collection: { name: 'spaces' } };
  const fixtures = Array.from({ length: 21 }, (_, i) => ({ id: String(i) }));
  const Venue = { aggregate: pipeline => {
    assert.deepEqual(pipeline[0].$match, {
      active: true, directoryListed: true, $or: ['name', 'address', 'area'].map(k => ({
        [k]: { $regex: '\\.\\*', $options: 'i' }
      }))
    });
    assert.equal(pipeline[2].$lookup.pipeline[0].$match.status, 'active');
    assert.deepEqual(pipeline[4].$lookup.pipeline[0].$match, {
      active: true, type: 'ground', $expr: { $eq: ['$tenantId', '$$venueTenant'] }
    });
    assert.equal(pipeline.at(-1).$project.tenantId, undefined);
    assert.deepEqual(pipeline[6].$lookup.pipeline[0].$match, {
      active: true, $expr: { $eq: ['$tenantId', '$$venueTenant'] }
    });
    return { option: async () => fixtures };
  } };
  const actual = await discoverVenues({ Venue, Business, Space }, { q: '.*', type: 'ground' });
  assert.equal(actual.venues.length, 20);
  assert.equal(actual.nextCursor, '19');
  assert.equal(String(directoryPipeline({ Business, Space }, { cursor: '6498690fb283a690057cd111' })[0].$match._id.$gt), '6498690fb283a690057cd111');
});

test('older owner edit omits directory fields instead of resetting metadata', async t => {
  let patch;
  const root = await start(t, { updateVenue: async (_tenant, id, data) => {
    patch = data;
    return { _id: id, directoryListed: true, area: 'Clifton', ...data };
  } });
  const endpoint = root + '/workspace/venues/6498690fb283a690057cd111';
  const body = { name: 'Club', address: 'Street', timezone: 'Asia/Karachi', parking: { status: 'available' } };
  const send = data => fetch(endpoint, { method: 'PUT',
    headers: { Cookie: 'sports_admin_session=owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(data) });
  const old = await send(body);
  assert.equal(old.status, 200);
  assert.deepEqual(patch, body);
  assert.equal((await old.json()).venue.directoryListed, true);
  assert.equal((await send({ ...body, area: 'Clifton', facilities: ['Lights'], directoryListed: true })).status, 200);
  assert.equal(patch.directoryListed, true);
  assert.deepEqual(patch.facilities, ['Lights']);
});

const uri = process.env.SPORTS_TEST_MONGODB_URI;
test('MongoDB public discovery excludes hidden, archived, suspended and cross-tenant spaces', { skip: !uri }, async t => {
  const db = await openDatabase({ uri, dbName: 'sports_backend_test_' + randomBytes(8).toString('hex') });
  t.after(async () => { try { await db.dropDatabase(); } finally { await db.close(); } });
  const accounts = await initAuthModels(db), catalog = await initCatalogModels(db);
  const a = await accounts.Business.create({ name: 'Public club', slug: 'club' });
  const b = await accounts.Business.create({ name: 'Suspended club', slug: 'other', status: 'suspended' });
  const venue = (name, tenantId, opts) => catalog.Venue.create({
    name, tenantId, address: 'Sea road', timezone: 'Asia/Karachi', parking: { status: 'available' }, ...opts
  });
  const court = (v, opts) => catalog.Space.create({
    tenantId: v.tenantId, venueId: v._id, name: 'Court', type: 'indoor', sports: ['football'],
    minPlayers: 2, maxPlayers: 10, hourlyRateMinor: 200000, currency: 'PKR',
    hours: [{ day: 5, start: 18, end: 22 }], ...opts
  });
  const publicVenue = await venue('Arena', a._id, { directoryListed: true, area: 'Clifton', facilities: ['Lights'] });
  const hidden = await venue('Hidden', a._id, {});
  const archived = await venue('Archived', a._id, { directoryListed: true, active: false });
  const suspended = await venue('Suspended', b._id, { directoryListed: true });
  await court(publicVenue, { name: 'Visible' });
  await court(publicVenue, { name: 'Outdoor', type: 'outdoor' });
  await court(publicVenue, { name: 'Wrong tenant', tenantId: b._id });
  await court(publicVenue, { name: 'Inactive', active: false });
  await court(hidden, {}); await court(archived, {}); await court(suspended, {});
  const root = await start(t, createCatalogService(catalog, accounts));
  const result = await (await fetch(root + '/public/discovery?type=indoor')).json();
  assert.equal(result.venues.length, 1);
  assert.equal(result.venues[0].businessSlug, 'club');
  assert.equal(result.venues[0].area, 'Clifton');
  assert.deepEqual(result.venues[0].facilities, ['Lights']);
  assert.deepEqual(result.venues[0].spaces.map(x => x.name), ['Visible', 'Outdoor']);
  assert.deepEqual(result.venues[0].spaceCounts, { indoor: 1, outdoor: 1, ground: 0 });
  assert(!('tenantId' in result.venues[0]));
  assert(!('directoryListed' in result.venues[0]));
  assert.equal((await (await fetch(root + '/public/discovery?q=Clifton')).json()).venues.length, 1);
  const direct = await (await fetch(root + '/public/club/venues')).json();
  assert(direct.venues.some(x => x.name === 'Hidden'));
});
