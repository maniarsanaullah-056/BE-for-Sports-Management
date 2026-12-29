import mongoose from 'mongoose';
const { Schema } = mongoose;
export function adminModel(db) {
  return db.model('Admin', new Schema({
    singleton: { type: String, required: true, enum: ['admin'], default: 'admin', unique: true, immutable: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    tokenVersion: { type: Number, required: true, default: 0 },
  }, { timestamps: true, collection: 'admins' }));
}
