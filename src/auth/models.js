import { Schema } from 'mongoose';
const oid = (ref, required = true) => ({ type: Schema.Types.ObjectId, ref, required });

export async function initAuthModels(conn) {
  const business = new Schema({
    name: { type: String, required: true, maxlength: 100 },
    slug: { type: String, required: true, maxlength: 64, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' }
  }, { timestamps: true });
  business.index({ slug: 1 }, { unique: true });
  const user = new Schema({
    email: { type: String, required: true, maxlength: 254, lowercase: true },
    role: { type: String, required: true, enum: ['super_admin', 'owner'] },
    tenantId: oid('Business', false),
    passwordHash: { type: String, select: false },
    credentialVersion: { type: Number, default: 0 },
    mfaLastStep: { type: Number, select: false },
    active: { type: Boolean, default: true }
  }, { timestamps: true });
  user.index({ email: 1 }, { unique: true });
  user.index({ role: 1 }, { unique: true, partialFilterExpression: { role: 'super_admin' } });
  user.index({ tenantId: 1 }, { unique: true, partialFilterExpression: { role: 'owner' } });
  const token = (name) => {
    const schema = new Schema({
      userId: oid('User'), digest: { type: String, required: true },
      expiresAt: { type: Date, required: true },
      ...(name === 'Session' && { credentialVersion: { type: Number, default: 0 }, mfaKeyId: String }),
      ...(name === 'OwnerPasswordReset' && { credentialVersion: { type: Number, required: true } })
    }, { timestamps: true });
    if (name === 'OwnerPasswordReset') schema.index({ userId: 1 }, { unique: true });
    schema.index({ digest: 1 }, { unique: true });
    schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    return conn.model(name, schema);
  };
  const rate = new Schema({ _id: String, hits: { type: Number, required: true }, expiresAt: { type: Date, required: true } });
  rate.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const audit = new Schema({
    actorId: oid('User'), tenantId: oid('Business'), subjectId: oid('User'),
    action: { type: String, enum: ['owner_reset_issued', 'owner_password_reset'], required: true },
    at: { type: Date, required: true }
  });
  audit.index({ tenantId: 1, at: -1 });
  const m = { Business: conn.model('Business', business), User: conn.model('User', user),
    Session: token('Session'), Invite: token('OwnerInvite'), Rate: conn.model('AuthRateBucket', rate),
    PasswordReset: token('OwnerPasswordReset'), AuthAudit: conn.model('AuthAuditEvent', audit) };
  for (const model of Object.values(m)) { await model.createCollection(); await model.createIndexes(); }
  return m;
}
