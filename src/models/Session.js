import mongoose from 'mongoose';
const { Schema } = mongoose;
export function sessionModel(db) {
  const schema = new Schema({
    adminId: { type: Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
  }, { timestamps: true, collection: 'admin_sessions' });
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  return db.model('AdminSession', schema);
}
