import { adminModel } from './Admin.js';
import { sessionModel } from './Session.js';
import { auditLogModel } from './AuditLog.js';
export async function initModels(db) {
  const models = { Admin: adminModel(db), Session: sessionModel(db), AuditLog: auditLogModel(db) };
  await Promise.all(Object.values(models).map(async model => {
    await model.createCollection();
    await model.createIndexes();
  }));
  return models;
}
