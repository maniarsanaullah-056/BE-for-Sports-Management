export function readConfig(env = process.env) {
  const port = Number(env.PORT ?? 5100);
  const uri = env.MONGODB_URI?.trim();
  const dbName = (env.MONGODB_DB_NAME || 'sports_management').trim();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  if (!uri || !/^mongodb(?:\+srv)?:\/\//i.test(uri)) throw new Error('Set MONGODB_URI to the Sports Management MongoDB connection string.');
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(dbName)) throw new Error('MONGODB_DB_NAME is invalid.');
  const production = env.NODE_ENV === 'production';
  let appOrigin;
  try {
    const origin = new URL(env.APP_ORIGIN || 'http://localhost:3000');
    if (origin.origin !== (env.APP_ORIGIN || 'http://localhost:3000') ||
        !(production ? origin.protocol === 'https:' : ['http:', 'https:'].includes(origin.protocol))) throw new Error();
    appOrigin = origin.origin;
  } catch { throw new Error('APP_ORIGIN must be a bare HTTP(S) origin; production requires HTTPS.'); }
  const holdMinutes = Number(env.BOOKING_HOLD_MINUTES || 30);
  if (!Number.isInteger(holdMinutes) || holdMinutes < 5 || holdMinutes > 180) throw new Error('BOOKING_HOLD_MINUTES must be an integer from 5 to 180.');
  return { host: env.HOST || '127.0.0.1', port, uri, dbName, appOrigin, production, holdMinutes };
}
