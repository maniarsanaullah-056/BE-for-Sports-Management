import { ApiError } from '../utils/http.js';
function validate(schema, key, output) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[key]);
    if (!parsed.success) return next(new ApiError(400, 'VALIDATION_FAILED', 'Please check your input.',
      parsed.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))));
    req[output] = parsed.data;
    next();
  };
}
export const validateBody = schema => validate(schema,'body','input');
export const validateQuery = schema => validate(schema,'query','validQuery');
export const validateParams = schema => validate(schema,'params','validParams');
