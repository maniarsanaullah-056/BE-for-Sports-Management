import { z } from 'zod';

const originList = z.string().transform(value => value.split(',').map(s => s.trim())).refine(values =>
  values.length > 0 && values.every(value => {
    try { const u = new URL(value); return u.origin === value && ['https:', 'http:'].includes(u.protocol); }
    catch { return false; }
  }), 'Use comma-separated HTTP(S) origins.');
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5100),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
  MONGODB_DB_NAME: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,37}$/).default('sports_management_v2'),
  JWT_SECRET: z.string().min(32),
  APP_ORIGIN: originList.prefault('http://localhost:3000'),
  SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(8),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production' && env.APP_ORIGIN.some(o => !o.startsWith('https://'))) {
    ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'Production requires HTTPS.' });
  }
});
export function readConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error('Invalid environment configuration: ' + parsed.error.issues.map(i => i.path.join('.')).join(', '));
  const v = parsed.data;
  return { host: v.HOST, port: v.PORT, uri: v.MONGODB_URI, dbName: v.MONGODB_DB_NAME,
    jwtSecret: v.JWT_SECRET, origins: v.APP_ORIGIN, production: v.NODE_ENV === 'production',
    sessionHours: v.SESSION_HOURS, bcryptRounds: v.BCRYPT_ROUNDS };
}
