import mongoose from 'mongoose';
const { Schema } = mongoose;
export function equipmentModel(db) {
  const schema = new Schema({
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
    sportId: { type: Schema.Types.ObjectId, ref: 'Sport', required: true },
    name: { type: String, required: true },
    rentPrice: { type: Number, required: true, min: 0, validate: Number.isInteger },
    stock: { type: Number, required: true, min: 0, validate: Number.isInteger },
    isActive: { type: Boolean, default: true },
    allocationVersion: { type: Number, default: 0, select: false },
  }, { timestamps: true });
  schema.index({ venueId: 1, sportId: 1, isActive: 1 });
  return db.model('Equipment', schema);
}
