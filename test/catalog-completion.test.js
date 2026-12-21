import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { makeAuthRouter } from '../src/auth/routes.js';
import { installCatalogRoutes } from '../src/catalog/routes.js';
import { CatalogConflict, createCatalogService, fitsReservation } from '../src/catalog/service.js';

const venueId = '6498690fb283a690057cd111';
const spaceId = '6498690fb283a690057cd112';
const path = '/workspace/venues/' + venueId;
const booking = {
  _id: '6498690fb283a690057cd113', reference: 'demo-ref', spaceId, sport: 'football', players: 10,
  startUtc: new Date('2026-12-25T14:00:00.000Z'), endUtc: new Date('2026-12-25T16:00:00.000Z'), status: 'confirmed',
  customerName: 'Private', phone: '+920000000000'
};
const venueInput = {
  name: 'Sports Club', address: 'Demo address', timezone: 'Asia/Karachi',
  parking: { status: 'limited', paid: true, cars: 5, bikes: 10, entrance: 'East gate',
    restrictions: 'No oversized vehicles', notes: 'Shared lot', feeMinor: 5000, feeCurrency: 'PKR' },
  photos: ['https://cdn.example.com/court.jpg']
};
const schedule = {
  hours: [{ day: 5, start: 19, end: 21 }], sports: ['football'],
  minPlayers: 2, maxPlayers: 12
};

test('schedule guards honor venue local hours and adjacent booked hours', () => {
  assert.equal(fitsReservation(schedule, 'Asia/Karachi', booking), true);
  assert.equal(fitsReservation({ ...schedule, hours: [{ day: 5, start: 19, end: 20 }] }, 'Asia/Karachi', booking), false);
  assert.equal(fitsReservation({ ...schedule, maxPlayers: 9 }, 'Asia/Karachi', booking), false);
  assert.equal(fitsReservation({ ...schedule, sports: ['cricket'] }, 'Asia/Karachi', booking), false);
});

test('owner-preview and conflict do not expose other tenants, and photos and parking validate', async t => {
  let submitted;
  const conflict = new CatalogConflict([{ kind: 'booking', reference: booking.reference }]);
  const catalog = {
    createVenue: async (tenantId, input) => { submitted = [tenantId, input]; return { _id: venueId, ...input }; },
    upcomingReservations: async (tenantId, id, sid) => tenantId === 'A' && id === venueId && (!sid || sid === spaceId)
      ? { reservations: conflict.reservations, truncated: false } : null,
    archiveVenue: async tenantId => {
      if (tenantId !== 'A') return null;
      throw conflict;
    }
  };
  const auth = { session: async token => token ? { role: 'owner', tenantId: token } : null };
  const router = makeAuthRouter(auth, {}, (r, guards) => installCatalogRoutes(r, guards, catalog));
  const server = createApp({ authRouter: router }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const send = (target, token, method = 'GET', body) => fetch('http://127.0.0.1:' + server.address().port + '/api' + target, {
    method, headers: { ...(token ? { Cookie: 'sports_admin_session=' + token } : {}), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  assert.equal((await send(path + '/reservations')).status, 401);
  assert.equal((await send(path + '/reservations', 'B')).status, 404);
  assert.equal((await send(path + '/spaces/' + spaceId + '/reservations', 'A')).status, 200);
  assert.equal((await send(path, 'B', 'DELETE')).status, 404);
  const res = await send(path, 'A', 'DELETE');
  assert.equal(res.status, 409);
  assert.deepEqual((await res.json()).reservations, conflict.reservations);
  for (const item of [
    { ...venueInput, photos: ['https://local.invalid/photo'] },
    { ...venueInput, photos: ['https://[::1]/photo'] },
    { ...venueInput, photos: ['https://user:pass@cdn.example.com/photo'] },
    { ...venueInput, parking: { ...venueInput.parking, paid: false } }
  ]) assert.equal((await send('/workspace/venues', 'A', 'POST', item)).status, 400);
  assert.equal((await send('/workspace/venues', 'A', 'POST', venueInput)).status, 201);
  assert.deepEqual(submitted, ['A', venueInput]);
});

test('service checks active reservations within tenant and refuses mutations before update', async () => {
  const session = Symbol('session'), calls = [];
  function query(value) {
    const methods = { select: () => methods, session: () => methods,
      sort: () => methods, limit: () => methods, lean: async () => value };
    return methods;
  }
  const db = {
    models: {},
    transaction: async operation => operation(session),
    model: name => {
      assert.equal(name, 'Booking');
      return { find: filter => {
        calls.push(filter);
        return query(filter.tenantId === 'A' ? [booking] : []);
      } };
    }
  };
  const venue = { ...venueInput, active: true };
  const Venue = {
    findOne: filter => query(filter.tenantId === 'A' ? venue : null),
    findOneAndUpdate: () => { throw new Error('Bad mutation'); },
  };
  const Space = {
    db,
    findOne: () => query({ ...schedule, active: true }),
    updateMany: async (filter, _patch, opts) => {
      assert.deepEqual(filter, { tenantId: 'A', venueId, active: true });
      assert.equal(opts.session, session);
    },
    findOneAndUpdate: () => { throw new Error('Bad mutation'); }
  };
  const service = createCatalogService({ Venue, Space }, {}, { clock: () => new Date('2026-12-24T00:00:00.000Z') });
  await assert.rejects(service.archiveVenue('A', venueId), error => {
    assert.equal(error.code, 'CATALOG_SCHEDULE_CONFLICT');
    assert.equal(error.reservations[0].reference, booking.reference);
    assert.equal(error.reservations[0].customerName, undefined);
    assert.equal(error.reservations[0].phone, undefined);
    return true;
  });
  await assert.rejects(service.archiveSpace('A', venueId, spaceId), CatalogConflict);
  await assert.rejects(service.updateSpace('A', venueId, spaceId, { ...schedule, maxPlayers: 9 }), CatalogConflict);
  assert.equal(await service.archiveVenue('B', venueId), null);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(filter => filter.tenantId === 'A' && filter.venueId === venueId));
});
