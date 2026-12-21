import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
export const digest = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const hour = 3_600_000;
export const hashPassword = password => argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });

export async function createAuthService(conn, m) {
  const dummy = await hashPassword(secret());
  const safeUser = u => ({ id: String(u._id), role: u.role, tenantId: u.tenantId ? String(u.tenantId) : null });
  async function canAccess(u) {
    if (!u?.active) return false;
    if (u.role === 'super_admin') return !u.tenantId;
    return u.role === 'owner' && Boolean(u.tenantId && await m.Business.exists({ _id: u.tenantId, status: 'active' }));
  }
  return {
    async login(email, password) {
      const u = await m.User.findOne({ email }).select('+passwordHash').lean();
      const ok = await argon2.verify(u?.passwordHash || dummy, password);
      if (!ok || !u?.passwordHash || !await canAccess(u)) return null;
      const token = secret();
      const expiresAt = new Date(Date.now() + 8 * hour);
      await m.Session.create({ userId: u._id, digest: digest(token), expiresAt });
      return { token, expiresAt, user: safeUser(u) };
    },
    async session(token) {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const row = await m.Session.findOne({ digest: digest(token), expiresAt: { $gt: new Date() } }).lean();
      const u = row && await m.User.findById(row.userId).lean();
      return await canAccess(u) ? safeUser(u) : null;
    },
    async logout(token) {
      if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) await m.Session.deleteOne({ digest: digest(token) });
    },
    async createBusiness(input) {
      const inviteToken = secret();
      const inviteExpiresAt = new Date(Date.now() + 24 * hour);
      const result = await conn.transaction(async session => {
        const [business] = await m.Business.create([{ name: input.name, slug: input.slug }], { session });
        const [owner] = await m.User.create([{ role: 'owner', tenantId: business._id, email: input.email }], { session });
        await m.Invite.create([{ userId: owner._id, digest: digest(inviteToken), expiresAt: inviteExpiresAt }], { session });
        return { id: String(business._id), name: business.name, slug: business.slug };
      });
      return { ...result, inviteToken, inviteExpiresAt };
    },
    async acceptInvite(token, password) {
      const key = digest(token);
      if (!await m.Invite.exists({ digest: key, expiresAt: { $gt: new Date() } })) return false;
      const passwordHash = await hashPassword(password);
      return conn.transaction(async session => {
        const invite = await m.Invite.findOneAndDelete({ digest: key, expiresAt: { $gt: new Date() } }, { session });
        if (!invite) return false;
        const result = await m.User.updateOne({ _id: invite.userId, role: 'owner', active: true, passwordHash: { $exists: false } }, { $set: { passwordHash } }, { session });
        return result.modifiedCount === 1;
      });
    },
    async listBusinesses() {
      return m.Business.find().select('name slug status createdAt updatedAt').sort({ createdAt: -1 }).limit(100).lean();
    },
    async workspace(tenantId) {
      return m.Business.findOne({ _id: tenantId, status: 'active' }).select('name slug status').lean();
    },
    async consume(key, max, windowMs, now = Date.now()) {
      const start = Math.floor(now / windowMs) * windowMs;
      const _id = digest(key + ':' + start);
      const expiresAt = new Date(start + windowMs);
      let row;
      try {
        row = await m.Rate.findOneAndUpdate({ _id }, { $inc: { hits: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, new: true });
      } catch (e) {
        if (e.code !== 11000) throw e;
        row = await m.Rate.findOneAndUpdate({ _id }, { $inc: { hits: 1 } }, { new: true });
      }
      return { allowed: Boolean(row && row.hits <= max), retryAfter: Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000)) };
    }
  };
}
