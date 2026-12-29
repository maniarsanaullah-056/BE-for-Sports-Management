import mongoose from 'mongoose';
const { Schema } = mongoose;
export function auditLogModel(db) {
  return db.model('AuditLog', new Schema({
    adminId: { type: Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
    action: { type: String, required: true },
    entity: { type: String, required: true, default: 'Admin' },
    entityId: { type: Schema.Types.ObjectId },
  }, { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }));
}
