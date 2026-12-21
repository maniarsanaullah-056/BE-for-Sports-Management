import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { isMfaConfigured, verifyMfaStep } from './mfa.js';
export const digest = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const hour = 3_600_000;
export const hashPassword = password => argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });

export async function createAuthService(conn, m, {
  mfaSecret = process.env.SPORTS_SUPER_ADMIN_TOTP_SECRET?.trim(), clock = Date.now
} = {}) {
  const mfaKeyId = isMfaConfigured(mfaSecret) ? digest(mfaSecret) : null;
  const dummy = await hashPassword(secret());
  const safeUser = u => ({ id: String(u._id), role: u.role, tenantId: u.tenantId ? String(u.tenantId) : null });
  async function canAccess(u) {
    if (!u?.active) return false;
    if (u.role === 'super_admin') return !u.tenantId;
    return u.role === 'owner' && Boolean(u.tenantId && await m.Business.exists({ _id: u.tenantId, status: 'active' }));
  }
  return {
    async login(email, password, { otp, requireMfa = false } = {}) {
      const u = await m.User.findOne({ email }).select('+passwordHash').lean();
      const ok = await argon2.verify(u?.passwordHash || dummy, password);
      if (!ok || !u?.passwordHash || !await canAccess(u)) return null;
      let verifiedMfaKey;
      if (u.role === 'super_admin' && (requireMfa || mfaSecret)) {
        if (!mfaKeyId) return { error: 'MFA_NOT_CONFIGURED' };
        const step = await verifyMfaStep(mfaSecret, otp, Math.floor(clock() / 1000));
        if (step === null) return { error: 'MFA_REQUIRED' };
        const consumed = await m.User.updateOne({ _id: u._id, role: 'super_admin', active: true,
          $or: [{ mfaLastStep: { $exists: false } }, { mfaLastStep: { $lt: step } }]
        }, { $set: { mfaLastStep: step } });
        if (!consumed.modifiedCount) return { error: 'MFA_REQUIRED' };
        verifiedMfaKey = mfaKeyId;
      }
      const token = secret();
      const expiresAt = new Date(clock() + 8 * hour);
      await m.Session.create({ userId: u._id, digest: digest(token), expiresAt,
        credentialVersion: u.credentialVersion ?? 0, mfaKeyId: verifiedMfaKey });
      return { token, expiresAt, user: safeUser(u), mfaVerified: Boolean(verifiedMfaKey) };
    },
    async session(token) {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const row = await m.Session.findOne({ digest: digest(token), expiresAt: { $gt: new Date(clock()) } }).lean();
      const u = row && await m.User.findById(row.userId).lean();
      if (!await canAccess(u) || (row.credentialVersion ?? 0) !== (u.credentialVersion ?? 0)) return null;
      if (u.role === 'super_admin' && mfaSecret && (!mfaKeyId || row.mfaKeyId !== mfaKeyId)) return null;
      return { ...safeUser(u), mfaVerified: Boolean(mfaKeyId && row.mfaKeyId === mfaKeyId) };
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
    async issueOwnerPasswordReset(actor, tenantId) {
      if (actor?.role !== 'super_admin') return null;
      const token = secret();
      const expiresAt = new Date(clock() + 20 * 60_000);
      return conn.transaction(async session => {
        if (!await m.Business.exists({ _id: tenantId, status: 'active' }).session(session)) return null;
        const owner = await m.User.findOne({ tenantId, role: 'owner', active: true,
          passwordHash: { $exists: true } }).session(session).lean();
        if (!owner) return null;
        await m.PasswordReset.updateOne({ userId: owner._id }, { $set: {
          digest: digest(token), expiresAt, credentialVersion: owner.credentialVersion ?? 0
        } }, { upsert: true, session });
        await m.AuthAudit.create([{ actorId: actor.id, tenantId, subjectId: owner._id,
          action: 'owner_reset_issued', at: new Date(clock()) }], { session });
        return { token, expiresAt };
      });
    },
    async completeOwnerPasswordReset(token, password) {
      const key = digest(token);
      if (!await m.PasswordReset.exists({ digest: key, expiresAt: { $gt: new Date(clock()) } })) return false;
      const passwordHash = await hashPassword(password);
      return conn.transaction(async session => {
        const reset = await m.PasswordReset.findOneAndDelete({ digest: key,
          expiresAt: { $gt: new Date(clock()) } }, { session });
        if (!reset) return false;
        const owner = await m.User.findOne({ _id: reset.userId, role: 'owner', active: true }).session(session).lean();
        if (!owner || (owner.credentialVersion ?? 0) !== reset.credentialVersion ||
            !await m.Business.exists({ _id: owner.tenantId, status: 'active' }).session(session)) return false;
        const version = reset.credentialVersion === 0
          ? { $or: [{ credentialVersion: 0 }, { credentialVersion: { $exists: false } }] }
          : { credentialVersion: reset.credentialVersion };
        const changed = await m.User.updateOne({ _id: reset.userId, role: 'owner', active: true, ...version },
          { $set: { passwordHash }, $inc: { credentialVersion: 1 } }, { session });
        if (!changed.modifiedCount) return false;
        await m.Session.deleteMany({ userId: reset.userId }, { session });
        await m.AuthAudit.create([{ actorId: reset.userId, tenantId: owner.tenantId, subjectId: reset.userId,
          action: 'owner_password_reset', at: new Date(clock()) }], { session });
        return true;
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
