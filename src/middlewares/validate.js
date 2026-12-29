import { ApiError } from '../utils/http.js';
export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return next(new ApiError(400, 'VALIDATION_FAILED', 'Please check your input.',
      parsed.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))));
    req.input = parsed.data;
    next();
  };
}
