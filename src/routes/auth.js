import { Router } from 'express';
import { authController } from '../controllers/auth.js';
import { requireAdmin } from '../middlewares/auth.js';
import { requireOrigin, loginLimiter, passwordLimiter } from '../middlewares/security.js';
import { validateBody } from '../middlewares/validate.js';
import { loginSchema, passwordSchema } from '../validators/auth.js';
export function authRouter(service, config) {
  const router = Router();
  const controller = authController(service, config);
  router.use(requireOrigin(config.origins));
  router.post('/login', loginLimiter(), validateBody(loginSchema), controller.login);
  router.post('/logout', controller.logout);
  router.get('/me', requireAdmin(service), controller.me);
  router.patch('/password', requireAdmin(service), passwordLimiter(), validateBody(passwordSchema), controller.password);
  return router;
}
