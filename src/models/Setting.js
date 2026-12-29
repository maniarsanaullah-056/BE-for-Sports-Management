import mongoose from 'mongoose';
const { Schema } = mongoose;
const cancellation = new Schema({
  freeBeforeHours: { type: Number, default: 24, min: 0, validate: Number.isInteger },
  lateAdvancePercent: { type: Number, default: 50, min: 0, max: 100 },
}, { _id: false });
const socialLinks = new Schema({
  facebook: { type: String, default: '' }, instagram: { type: String, default: '' },
  whatsapp: { type: String, default: '' }, website: { type: String, default: '' },
}, { _id: false });
const instructions = new Schema({
  cash: { type: String, default: '' }, bank_transfer: { type: String, default: '' },
  jazzcash: { type: String, default: '' }, easypaisa: { type: String, default: '' },
}, { _id: false });
export function settingModel(db) {
  return db.model('Setting', new Schema({
    singleton: { type: String, unique: true, immutable: true, default: 'business', required: true },
    businessName: { type: String, default: 'Sports Management', required: true },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    address: { type: String, default: '' },
    socialLinks: { type: socialLinks, default: () => ({}) },
    salesTaxPercent: { type: Number, default: 0, min: 0, max: 100 },
    advancePercent: { type: Number, default: 30, min: 0, max: 100 },
    cancellationPolicy: { type: cancellation, default: () => ({}) },
    paymentInstructions: { type: instructions, default: () => ({}) },
    pendingExpiryHours: { type: Number, default: 6, min: 1, validate: Number.isInteger },
  }, { timestamps: true }));
}
