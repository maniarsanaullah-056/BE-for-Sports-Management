import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from 'otplib';
import { createApp } from '../src/app.js';
import { makeAuthRouter } from '../src/auth/routes.js';
import { createAuthService, digest, hashPassword } from '../src/auth/service.js';

const tenantId = '123456789012345678901234';
const otpKey = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'; // Synthetic only.
const original = 'Original-Pass-Test-123';
const replacement = 'Replacement-Pass-Test-456';
const admin = 'admin@example.test';
const owner = 'owner@example.test';
const badToken = 'a'.repeat(43);

function deferred(fn) {
  const q = { select: () => q, session: () => q, lean: () => Promise.resolve(fn()),
    then: (ok, fail) => Promise.resolve().then(fn).then(ok, fail) };
  return q;
}

async function fixture(t, { production = false, mfaSecret = null } = {}) {
  let now = Date.parse('2026-12-21T10:15:00Z');
  const clock = () => now, tick = ms => { now += ms; };
  const hashes = await hashPassword(original);
  const people = [
    { _id: 'admin', role: 'super_admin', email: admin, active: true, passwordHash: hashes },
    { _id: 'owner', tenantId, role: 'owner', email: owner, active: true, passwordHash: hashes }
  ];
  const sessions = new Map(), resets = new Map(), events = [], rates = new Map();
  const m = {
    User: {
      findOne: filter => deferred(() => {
        const u = people.find(x => Object.entries(filter).every(([k, v]) =>
          k === 'passwordHash' ? Boolean(x.passwordHash) : x[k] === v));
        return u ? { ...u } : null;
      }),
      findById: id => deferred(() => people.find(u => u._id === id)),
      async updateOne(filter, update) {
        const row = people.find(u => u._id === filter._id && u.role === filter.role && u.active === true);
        if (!row) return { modifiedCount: 0 };
        if ('mfaLastStep' in update.$set && row.mfaLastStep !== undefined && row.mfaLastStep >= update.$set.mfaLastStep)
          return { modifiedCount: 0 };
        if (filter.credentialVersion !== undefined && row.credentialVersion !== filter.credentialVersion)
          return { modifiedCount: 0 };
        Object.assign(row, update.$set);
        if (update.$inc) row.credentialVersion = (row.credentialVersion ?? 0) + update.$inc.credentialVersion;
        return { modifiedCount: 1 };
      }
    },
    Business: { exists: ({ _id, status }) => deferred(() => _id === tenantId && status === 'active') },
    Session: {
      create: async doc => sessions.set(doc.digest, doc),
      findOne: ({ digest: key, expiresAt }) => deferred(() => {
        const row = sessions.get(key);
        return row?.expiresAt > expiresAt.$gt ? row : null;
      }),
      deleteOne: async ({ digest: key }) => sessions.delete(key),
      deleteMany: async ({ userId }) => { for (const [k, row] of sessions) if (row.userId === userId) sessions.delete(k); }
    },
    PasswordReset: {
      updateOne: async ({ userId }, { $set }) => resets.set(userId, { userId, ...$set }),
      exists: async ({ digest: key, expiresAt }) => [...resets.values()].some(r => r.digest === key && r.expiresAt > expiresAt.$gt),
      async findOneAndDelete({ digest: key, expiresAt }) {
        const reset = [...resets.values()].find(r => r.digest === key && r.expiresAt > expiresAt.$gt);
        if (!reset) return null;
        resets.delete(reset.userId);
        return reset;
      }
    },
    AuthAudit: { create: async rows => events.push(...rows) },
    Rate: {
      async findOneAndUpdate({ _id }) {
        const hits = (rates.get(_id) || 0) + 1;
        rates.set(_id, hits);
        return { hits };
      }
    }
  };
  const service = await createAuthService({ transaction: callback => callback({}) }, m, { mfaSecret, clock });
  const server = createApp({ authRouter: makeAuthRouter(service, { production, appOrigin: 'https://sports.example.test' }) })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, { cookie, body } = {}) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://sports.example.test', ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const login = (email, password = original, otp) => request('/auth/login', { body: { email, password, otp } });
  const sessionCookie = response => response.headers.get('set-cookie')?.split(';')[0];
  return { request, login, sessionCookie, tick, clock, events, sessions, resets, people };
}

test('production admin requires authentic TOTP, consumes each step once, and rejects legacy sessions', async t => {
  const f = await fixture(t, { production: true, mfaSecret: otpKey });
  const missing = await f.login(admin);
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).code, 'MFA_REQUIRED');
  assert.equal(missing.headers.get('set-cookie'), null);
  f.sessions.set(digest(badToken), { userId: 'admin', expiresAt: new Date(f.clock() + 60_000) });
  assert.equal((await f.request('/auth/me', { cookie: 'sports_admin_session=' + badToken })).status, 401);

  const otp = await generate({ secret: otpKey, epoch: Math.floor(f.clock() / 1000) });
  const invalid = otp === '000000' ? '000001' : '000000';
  assert.equal((await f.login(admin, original, invalid)).status, 401);
  const results = await Promise.all([f.login(admin, original, otp), f.login(admin, original, otp)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
  const success = results.find(r => r.ok);
  assert.match(success.headers.get('set-cookie'), /Secure/i);
  const profile = await f.request('/auth/me', { cookie: f.sessionCookie(success) });
  assert.deepEqual(await profile.json(), { user: { id: 'admin', role: 'super_admin', tenantId: null } });
  assert.equal((await f.login(owner)).status, 200);
});

test('unconfigured production never issues a Super Admin session', async t => {
  const f = await fixture(t, { production: true });
  const blocked = await f.login(admin);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get('set-cookie'), null);
  assert.equal(f.sessions.size, 0);
});

test('owner reset is admin-only, expires, replaces earlier tokens, revokes sessions, and is single use', async t => {
  const f = await fixture(t);
  const adminCookie = f.sessionCookie(await f.login(admin));
  const ownerCookie = f.sessionCookie(await f.login(owner));
  const route = '/platform/businesses/' + tenantId + '/owner-password-reset';
  const complete = token => f.request('/auth/password-reset/complete', { body: { token, password: replacement } });
  assert.equal((await f.request(route, { cookie: ownerCookie, body: {} })).status, 403);
  const issue = async () => {
    const response = await f.request(route, { cookie: adminCookie, body: {} });
    assert.equal(response.status, 201);
    return response.json();
  };
  const first = await issue();
  assert.notEqual(f.resets.get('owner').digest, first.token);
  f.tick(20 * 60_000 + 1);
  assert.equal((await complete(first.token)).status, 400);
  const superseded = await issue(), latest = await issue();
  assert.equal((await complete(superseded.token)).status, 400);
  assert.equal((await complete(latest.token)).status, 204);
  assert.equal((await complete(latest.token)).status, 400);
  assert.equal((await f.request('/auth/me', { cookie: ownerCookie })).status, 401);
  f.sessions.set(digest(badToken), { userId: 'owner', credentialVersion: 0, expiresAt: new Date(f.clock() + 60_000) });
  assert.equal((await f.request('/auth/me', { cookie: 'sports_admin_session=' + badToken })).status, 401);
  assert.equal((await f.login(owner, original)).status, 401);
  assert.equal((await f.login(owner, replacement)).status, 200);
  assert.equal(f.people[1].credentialVersion, 1);
  assert.equal(f.events.filter(x => x.action === 'owner_password_reset').length, 1);
  assert.ok(f.events.every(e => !('token' in e) && !('password' in e)));
});
