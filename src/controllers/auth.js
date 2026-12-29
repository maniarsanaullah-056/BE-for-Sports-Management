import { ok } from '../utils/http.js';
import { SESSION_COOKIE } from '../middlewares/auth.js';
export function authController(service, config) {
  const cookie = { httpOnly: true, secure: config.production, sameSite: 'lax', path: '/api/v1' };
  return {
    login: async (req, res) => {
      const result = await service.login(req.input, req.cookies[SESSION_COOKIE]);
      res.cookie(SESSION_COOKIE, result.token, { ...cookie, expires: result.expiresAt });
      return ok(res, result.admin);
    },
    me: (req, res) => ok(res, service.publicAdmin(req.admin)),
    logout: async (req, res) => {
      await service.logout(req.cookies[SESSION_COOKIE]);
      res.clearCookie(SESSION_COOKIE, cookie);
      return ok(res, { message: 'Signed out.' });
    },
    password: async (req, res) => {
      await service.changePassword(req.admin, req.input);
      res.clearCookie(SESSION_COOKIE, cookie);
      return ok(res, { message: 'Password changed. Sign in again.' });
    },
  };
}
