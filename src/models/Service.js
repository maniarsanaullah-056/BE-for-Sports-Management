import mongoose from 'mongoose';
const { Schema } = mongoose;
export function serviceModel(db) {
  return db.model('Service', new Schema({
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: '' },
    image: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
  }, { timestamps: true }));
}
