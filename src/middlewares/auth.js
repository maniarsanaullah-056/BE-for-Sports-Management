export const SESSION_COOKIE = 'sports_admin_session_v2';
export const requireAdmin = service => async (req, _res, next) => {
  req.admin = await service.authenticate(req.cookies[SESSION_COOKIE]);
  next();
};
