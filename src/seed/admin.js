import bcrypt from 'bcrypt';
import { readConfig } from '../config/env.js';
import { connectDatabase } from '../config/database.js';
import { initModels } from '../models/index.js';
import { seedAdminSchema } from '../validators/auth.js';

async function main() {
  const parsed = seedAdminSchema.safeParse({ email: process.env.ADMIN_EMAIL, name: process.env.ADMIN_NAME, password: process.env.ADMIN_PASSWORD });
  if (!parsed.success) throw new Error('Set valid ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD (12 characters, maximum 72 bytes).');
  const config = readConfig();
  const db = await connectDatabase(config);
  try {
    const { Admin } = await initModels(db);
    const v = parsed.data;
    const passwordHash = await bcrypt.hash(v.password, config.bcryptRounds);
    const result = await Admin.updateOne({ singleton: 'admin' },
      { $setOnInsert: { singleton: 'admin', email: v.email, name: v.name, passwordHash, tokenVersion: 0 } }, { upsert: true });
    console.log(result.upsertedCount ? 'Admin created.' : 'Admin already exists. Existing credentials were not changed.');
  } finally { await db.close(); }
}
main().catch(() => { console.error('Admin provisioning failed. Check environment and database configuration.'); process.exitCode = 1; });
