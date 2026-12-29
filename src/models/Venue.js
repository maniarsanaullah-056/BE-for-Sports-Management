import mongoose from 'mongoose';
const { Schema } = mongoose;
const day = new Schema({
  openMin: { type: Number, min: 0, max: 1410, required: true },
  closeMin: { type: Number, min: 30, max: 1800, required: true },
  closed: { type: Boolean, required: true },
}, { _id: false });
const weeklyHours = new Schema(Object.fromEntries(
  ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(key => [key, { type: day, required: true }])
), { _id: false });
const sportRate = new Schema({
  sportId: { type: Schema.Types.ObjectId, ref: 'Sport', required: true },
  hourlyRate: { type: Number, required: true, min: 0, validate: Number.isInteger },
}, { _id: false });
export function venueModel(db) {
  const schema = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: '' },
    area: { type: String, required: true },
    address: { type: String, required: true },
    mapUrl: { type: String, default: '' },
    images: { type: [String], default: [] },
    amenities: { type: [String], default: [] },
    capacity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    sports: { type: [sportRate], required: true, validate: v => v.length > 0 },
    weeklyHours: { type: weeklyHours, required: true },
    isActive: { type: Boolean, default: true, index: true },
    allocationVersion: { type: Number, default: 0, select: false },
  }, { timestamps: true });
  schema.index({ isActive: 1, 'sports.sportId': 1 });
  schema.index({ isActive: 1, area: 1 });
  return db.model('Venue', schema);
}
