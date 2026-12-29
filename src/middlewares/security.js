import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../utils/http.js';

export function requireOrigin(origins) {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (!origins.includes(req.get('Origin'))) return next(new ApiError(403, 'ORIGIN_DENIED', 'Request origin is not allowed.'));
    next();
  };
}
export const loginLimiter = () => rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
});
export const passwordLimiter = () => rateLimit({
  windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
});
export function rejectMongoOperators(req, _res, next) {
  const unsafe = value => value && typeof value === 'object' && Object.entries(value).some(([key, item]) =>
    key.startsWith('$') || key.includes('.') || ['__proto__', 'constructor', 'prototype'].includes(key) || unsafe(item));
  if (unsafe(req.body) || unsafe(req.query)) return next(new ApiError(400, 'INVALID_INPUT', 'Invalid input.'));
  next();
}
