import { z } from 'zod';
import { readConfig } from '../config.js';
import { openDatabase } from '../db.js';
import { initAuthModels } from './models.js';
import { hashPassword } from './service.js';

async function run() {
  const email = z.string().trim().toLowerCase().email().max(254).parse(process.env.SPORTS_SUPER_ADMIN_EMAIL);
  const password = z.string().min(12).max(128).parse(process.env.SPORTS_SUPER_ADMIN_PASSWORD);
  const db = await openDatabase(readConfig());
  try {
    const { User } = await initAuthModels(db);
    if (await User.exists({ role: 'super_admin' })) throw new Error('Super Admin already exists.');
    await User.create({ email, role: 'super_admin', passwordHash: await hashPassword(password) });
    console.log('Super Admin created.');
  } finally { await db.close(); }
}
run().catch(() => { console.error('Could not provision Super Admin. Check the database and bootstrap settings; no credentials were printed.'); process.exitCode = 1; });
