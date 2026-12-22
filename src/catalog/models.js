import { Schema } from 'mongoose';

export async function initCatalogModels(conn) {
  const tenantId = { type: Schema.Types.ObjectId, ref: 'Business', required: true };
  const base = { timestamps: true, strict: 'throw' };
  const parking = new Schema({
    status: { type: String, enum: ['available', 'limited', 'nearby', 'unavailable'], required: true },
    paid: Boolean,
    cars: { type: Number, min: 0, max: 10000 },
    bikes: { type: Number, min: 0, max: 10000 },
    notes: { type: String, maxlength: 500 },
    entrance: { type: String, maxlength: 250 },
    restrictions: { type: String, maxlength: 500 },
    feeMinor: { type: Number, min: 0, max: 1e9 },
    feeCurrency: { type: String, match: /^[A-Z]{3}$/ }
  }, { _id: false });
  const hours = new Schema({ day: Number, start: Number, end: Number }, { _id: false });
  const venue = new Schema({
    tenantId, name: { type: String, required: true }, address: { type: String, required: true },
    timezone: { type: String, required: true }, parking: { type: parking, required: true },
    area: {type: String, maxlength: 120},
    facilities: {type: [{type: String, maxlength: 60}], default: undefined},
    directoryListed: {type: Boolean, default: false},
    photos: { type: [{ type: String, maxlength: 2048 }], default: undefined },
    active: { type: Boolean, default: true }, scheduleVersion: { type: Number, default: 0 }
  }, base);
  venue.index({ tenantId: 1, active: 1, name: 1 });
  venue.index({active: 1, directoryListed: 1, _id: 1}, {
    partialFilterExpression: {active: true, directoryListed: true}, name: 'directory_visible_cursor'
  });
  const space = new Schema({
    tenantId, venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
    name: { type: String, required: true }, type: { type: String, enum: ['indoor', 'outdoor', 'ground'], required: true },
    sports: { type: [String], required: true }, minPlayers: { type: Number, required: true },
    maxPlayers: { type: Number, required: true }, hourlyRateMinor: { type: Number, required: true },
    currency: { type: String, required: true }, hours: { type: [hours], required: true },
    active: { type: Boolean, default: true }, scheduleVersion: { type: Number, default: 0 }
  }, base);
  space.index({ tenantId: 1, venueId: 1, active: 1 });
  space.index({tenantId: 1, venueId: 1, active: 1, type: 1, _id: 1}, {name: 'directory_visible_spaces'});
  const models = { Venue: conn.model('Venue', venue), Space: conn.model('Space', space) };
  for (const model of Object.values(models)) { await model.createCollection(); await model.createIndexes(); }
  return models;
}
