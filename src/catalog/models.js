import { Schema } from 'mongoose';

export async function initCatalogModels(conn) {
  const tenantId = { type: Schema.Types.ObjectId, ref: 'Business', required: true };
  const base = { timestamps: true, strict: 'throw' };
  const parking = new Schema({
    status: { type: String, enum: ['available', 'limited', 'nearby', 'unavailable'], required: true },
    paid: Boolean, cars: Number, bikes: Number, notes: String
  }, { _id: false });
  const hours = new Schema({ day: Number, start: Number, end: Number }, { _id: false });
  const venue = new Schema({
    tenantId, name: { type: String, required: true }, address: { type: String, required: true },
    timezone: { type: String, required: true }, parking: { type: parking, required: true },
    active: { type: Boolean, default: true }
  }, base);
  venue.index({ tenantId: 1, active: 1, name: 1 });
  const space = new Schema({
    tenantId, venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
    name: { type: String, required: true }, type: { type: String, enum: ['indoor', 'outdoor', 'ground'], required: true },
    sports: { type: [String], required: true }, minPlayers: { type: Number, required: true },
    maxPlayers: { type: Number, required: true }, hourlyRateMinor: { type: Number, required: true },
    currency: { type: String, required: true }, hours: { type: [hours], required: true },
    active: { type: Boolean, default: true }, scheduleVersion: { type: Number, default: 0 }
  }, base);
  space.index({ tenantId: 1, venueId: 1, active: 1 });
  const models = { Venue: conn.model('Venue', venue), Space: conn.model('Space', space) };
  for (const model of Object.values(models)) { await model.createCollection(); await model.createIndexes(); }
  return models;
}
