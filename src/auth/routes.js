import express from 'express';
import cookieParser from 'cookie-parser';
import { z } from 'zod';

const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(12).max(128);
const loginSchema = z.object({ email, password: z.string().min(1).max(128),
  otp: z.string().regex(/^[0-9]{6}$/).optional() }).strict();
const businessId = z.string().regex(/^[a-fA-F0-9]{24}$/);
const inviteSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password }).strict();
const businessSchema = z.object({ name: z.string().trim().min(1).max(100), slug: z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), email }).strict();
const minute = 60_000;
const sessionCookie = 'sports_admin_session';
const deny = (res, code, message) => res.status(code).json({ message });
const publicActor = ({ id, tenantId, role }) => ({ id, tenantId, role });

export function makeAuthRouter(service, { appOrigin = 'http://localhost:3000', production = false } = {}, install = () => {}) {
  const router = express.Router();
  const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/api' };
  router.use((req, res, next) => {
    const origin = req.get('origin');
    res.vary('Origin');
    if (origin === appOrigin) {
      res.set('Access-Control-Allow-Origin', appOrigin);
      res.set('Access-Control-Allow-Credentials', 'true');
    }
    if (!['GET','HEAD','OPTIONS'].includes(req.method) &&
        ((origin && origin !== appOrigin) || req.get('sec-fetch-site') === 'cross-site')) return deny(res, 403, 'Origin not allowed.');
    if (req.method === 'OPTIONS' && origin === appOrigin) {
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Idempotency-Key');
      return res.status(204).end();
    }
    next();
  });
  router.use(express.json({ limit: '16kb' }), cookieParser());
  const read = (schema, req, res) => {
    const found = schema.safeParse(req.body);
    if (!found.success) { deny(res, 400, 'Invalid input.'); return null; }
    return found.data;
  };
  async function limit(res, key, max, windowMs) {
    const check = await service.consume(key, max, windowMs);
    if (check.allowed) return true;
    res.set('Retry-After', String(check.retryAfter));
    deny(res, 429, 'Too many requests. Please try again later.');
    return false;
  }
  async function need(req, res, next) {
    const u = await service.session(req.cookies[sessionCookie]);
    if (!u) return deny(res, 401, 'Sign in required.');
    if (production && u.role === 'super_admin' && !u.mfaVerified) return deny(res, 403, 'Super Admin requires MFA before production access.');
    req.actor = publicActor(u); next();
  }
  const role = expected => (req, res, next) => req.actor.role === expected ? next() : deny(res, 403, 'Access denied.');
  router.post('/auth/login', async (req, res) => {
    if (!await limit(res, 'login-ip:' + req.ip, 30, 15 * minute)) return;
    const v = read(loginSchema, req, res); if (!v) return;
    if (!await limit(res, 'login-account:' + v.email, 8, 15 * minute)) return;
    const result = await service.login(v.email, v.password, { otp: v.otp, requireMfa: production });
    if (!result) return deny(res, 401, 'Invalid sign-in details.');
    if (result.error === 'MFA_REQUIRED') return res.status(401).json({ code: 'MFA_REQUIRED', message: 'Enter a valid unused authenticator code.' });
    if (result.error === 'MFA_NOT_CONFIGURED') return deny(res, 403, 'Super Admin MFA is not configured.');
    if (production && result.user.role === 'super_admin' && !result.mfaVerified) {
      await service.logout(result.token);
      return deny(res, 403, 'Super Admin requires MFA before production access.');
    }
    const oldToken = req.cookies[sessionCookie];
    if (oldToken) await service.logout(oldToken);
    res.cookie(sessionCookie, result.token, { ...cookie, expires: result.expiresAt });
    return res.json({ user: publicActor(result.user) });
  });
  router.get('/auth/me', need, (req, res) => res.json({ user: req.actor }));
  router.post('/auth/logout', async (req, res) => {
    await service.logout(req.cookies[sessionCookie]);
    res.clearCookie(sessionCookie, cookie);
    return res.status(204).end();
  });
  router.post('/auth/owner-invite/accept', async (req, res) => {
    if (!await limit(res, 'invite-ip:' + req.ip, 12, 15 * minute)) return;
    const v = read(inviteSchema, req, res); if (!v) return;
    if (!await service.acceptInvite(v.token, v.password)) return deny(res, 400, 'Invite is invalid or expired.');
    return res.status(204).end();
  });
  router.post('/auth/password-reset/complete', async (req, res) => {
    if (!await limit(res, 'reset-ip:' + req.ip, 10, 15 * minute)) return;
    const v = read(inviteSchema, req, res); if (!v) return;
    if (!await limit(res, 'reset-token:' + v.token, 5, 15 * minute)) return;
    if (!await service.completeOwnerPasswordReset(v.token, v.password)) return deny(res, 400, 'Reset is invalid or expired.');
    return res.status(204).end();
  });
  router.post('/platform/businesses/:businessId/owner-password-reset', need, role('super_admin'), async (req, res) => {
    const id = businessId.safeParse(req.params.businessId);
    if (!id.success) return deny(res, 400, 'Invalid input.');
    if (!await limit(res, 'reset-issue-admin:' + req.actor.id, 10, 15 * minute)) return;
    if (!await limit(res, 'reset-issue-business:' + id.data, 3, 15 * minute)) return;
    const result = await service.issueOwnerPasswordReset(req.actor, id.data);
    if (!result) return deny(res, 404, 'Active owner account not found.');
    return res.status(201).json(result);
  });
  router.get('/platform/businesses', need, role('super_admin'), async (_req, res) => res.json({ businesses: await service.listBusinesses() }));
  router.post('/platform/businesses', need, role('super_admin'), async (req, res) => {
    const v = read(businessSchema, req, res); if (!v) return;
    try { return res.status(201).json(await service.createBusiness(v)); }
    catch (e) { if (e.code === 11000) return deny(res, 409, 'Business slug or owner already exists.'); throw e; }
  });
  router.get('/workspace', need, role('owner'), async (req, res) => {
    const workspace = await service.workspace(req.actor.tenantId);
    if (!workspace) return deny(res, 404, 'Workspace unavailable.');
    return res.json({ workspace });
  });
  install(router, { need, role, limit });
  router.use((e, _req, res, next) => {
    if (e.status === 400 || e.status === 413) return deny(res, e.status, 'Invalid request body.');
    next(e);
  });
  return router;
}
