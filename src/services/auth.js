import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createHash, randomUUID } from 'node:crypto';
import { ApiError } from '../utils/http.js';

const issuer = 'sports-management';
const audience = 'sports-admin';
const digest = value => createHash('sha256').update(value).digest('hex');
const publicAdmin = admin => ({ id: String(admin._id), name: admin.name, email: admin.email, role: 'admin' });
const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'Sign in required.');

export async function createAuthService(db, { Admin, Session, AuditLog }, config) {
  const dummyHash = await bcrypt.hash(randomUUID(), config.bcryptRounds);
  const sign = admin => jwt.sign({ version: admin.tokenVersion }, config.jwtSecret, {
    algorithm: 'HS256', issuer, audience, subject: String(admin._id), jwtid: randomUUID(),
    expiresIn: config.sessionHours * 3600,
  });
  const verify = token => {
    try { return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer, audience }); }
    catch { return null; }
  };
  async function authenticate(token) {
    const payload = typeof token === 'string' ? verify(token) : null;
    if (!payload || !/^[a-f0-9]{24}$/i.test(payload.sub) || !Number.isInteger(payload.version)) throw unauthorized();
    const [admin, session] = await Promise.all([
      Admin.findOne({ _id: payload.sub, tokenVersion: payload.version }),
      Session.findOne({ adminId: payload.sub, tokenHash: digest(token), expiresAt: { $gt: new Date() } }),
    ]);
    if (!admin || !session) throw unauthorized();
    return admin;
  }
  async function login({ email, password }, previousToken) {
    const admin = await Admin.findOne({ email }).select('+passwordHash');
    const valid = await bcrypt.compare(password, admin?.passwordHash || dummyHash);
    if (!admin || !valid) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    const token = sign(admin);
    const expiresAt = new Date(verify(token).exp * 1000);
    await db.transaction(async session => {
      const current = await Admin.findOne({ _id: admin._id, tokenVersion: admin.tokenVersion }).session(session);
      if (!current) throw unauthorized();
      if (typeof previousToken === 'string') await Session.deleteOne({ adminId: admin._id, tokenHash: digest(previousToken) }).session(session);
      await Session.create([{ adminId: admin._id, tokenHash: digest(token), expiresAt }], { session });
      await AuditLog.create([{ adminId: admin._id, action: 'auth.login', entityId: admin._id }], { session });
    });
    return { token, expiresAt, admin: publicAdmin(admin) };
  }
  async function logout(token) {
    if (typeof token !== 'string') return;
    await db.transaction(async session => {
      const existing = await Session.findOneAndDelete({ tokenHash: digest(token) }, { session });
      if (existing) await AuditLog.create([{ adminId: existing.adminId, action: 'auth.logout', entityId: existing.adminId }], { session });
    });
  }
  async function changePassword(admin, { currentPassword, newPassword }) {
    const current = await Admin.findOne({ _id: admin._id, tokenVersion: admin.tokenVersion }).select('+passwordHash');
    if (!current || !await bcrypt.compare(currentPassword, current.passwordHash))
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    const passwordHash = await bcrypt.hash(newPassword, config.bcryptRounds);
    await db.transaction(async session => {
      const result = await Admin.updateOne({ _id: current._id, tokenVersion: current.tokenVersion },
        { $set: { passwordHash }, $inc: { tokenVersion: 1 } }, { session });
      if (result.modifiedCount !== 1) throw unauthorized();
      await Session.deleteMany({ adminId: current._id }).session(session);
      await AuditLog.create([{ adminId: current._id, action: 'auth.password_changed', entityId: current._id }], { session });
    });
  }
  return { login, logout, authenticate, changePassword, publicAdmin };
}
