import { messageModel } from './Message.js';
import { feedbackModel } from './Feedback.js';
import { invoiceModel } from './Invoice.js';
import { paymentModel } from './Payment.js';
import { expenseModel } from './Expense.js';
import { blockModel } from './Block.js';
import { bookingModel } from './Booking.js';
import { slotLockModel } from './SlotLock.js';
import { counterModel } from './Counter.js';
import { adminModel } from './Admin.js';
import { sessionModel } from './Session.js';
import { auditLogModel } from './AuditLog.js';
import { sportModel } from './Sport.js';
import { serviceModel } from './Service.js';
import { venueModel } from './Venue.js';
import { equipmentModel } from './Equipment.js';
import { settingModel } from './Setting.js';
export async function initModels(db) {
  const models = { Admin: adminModel(db), Session: sessionModel(db), AuditLog: auditLogModel(db),
    Message:messageModel(db), Feedback:feedbackModel(db),
    Invoice:invoiceModel(db), Payment:paymentModel(db), Expense:expenseModel(db),
    Block:blockModel(db), Booking:bookingModel(db), SlotLock:slotLockModel(db), Counter:counterModel(db),
    Sport:sportModel(db), Service:serviceModel(db), Venue:venueModel(db), Equipment:equipmentModel(db), Setting:settingModel(db) };
  await Promise.all(Object.values(models).map(async model => {
    await model.createCollection();
    await model.createIndexes();
  }));
  await models.Setting.updateOne({singleton:'business'}, {$setOnInsert:{singleton:'business'}},
    {upsert:true,setDefaultsOnInsert:true});
  return models;
}
