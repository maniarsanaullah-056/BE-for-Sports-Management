export function readConfig(env = process.env) {
  const port = Number(env.PORT ?? 5100);
  const uri = env.MONGODB_URI?.trim();
  const dbName = (env.MONGODB_DB_NAME || 'sports_management').trim();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  if (!uri || !/^mongodb(?:\+srv)?:\/\//i.test(uri)) throw new Error('Set MONGODB_URI to the Sports Management MongoDB connection string.');
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(dbName)) throw new Error('MONGODB_DB_NAME is invalid.');
  return { host: env.HOST || '127.0.0.1', port, uri, dbName };
}
