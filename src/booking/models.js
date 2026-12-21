import { Schema } from 'mongoose';
const oid=(ref)=>({type:Schema.Types.ObjectId,ref,required:true});
export async function initBookingModels(conn) {
  const schema=new Schema({
    tenantId:oid('Business'),venueId:oid('Venue'),spaceId:oid('Space'),
    reference:{type:String,required:true},idempotencyKey:{type:String,required:true,select:false},requestDigest:{type:String,required:true,select:false},
    customerName:{type:String,required:true},phone:{type:String,required:true,select:false},timezone:{type:String,required:true},
    sport:{type:String,required:true},players:{type:Number,required:true},startUtc:{type:Date,required:true},endUtc:{type:Date,required:true},
    status:{type:String,enum:['pending','confirmed','cancelled','declined','expired','completed'],required:true},
    expiresAt:Date,completedAt:Date,completedBy:{type:Schema.Types.ObjectId,ref:'User'},
    ledgerVersion:{type:Number,default:0,select:false},
    quotedMinor:{type:Number,required:true},currency:{type:String,required:true},spaceName:String,venueName:String
  },{timestamps:true,strict:'throw'});
  schema.index({tenantId:1,reference:1},{unique:true});
  schema.index({tenantId:1,idempotencyKey:1},{unique:true});
  schema.index({tenantId:1,spaceId:1,startUtc:1});
  schema.index({tenantId:1,status:1,expiresAt:1});
  const claim=new Schema({tenantId:oid('Business'),spaceId:oid('Space'),bookingId:oid('Booking'),slotStartUtc:{type:Date,required:true},expiresAt:Date},{timestamps:true});
  claim.index({tenantId:1,spaceId:1,slotStartUtc:1},{unique:true});
  claim.index({tenantId:1,bookingId:1});
  const m={Booking:conn.model('Booking',schema),SlotClaim:conn.model('SlotClaim',claim)};
  for(const model of Object.values(m)){await model.createCollection();await model.createIndexes();}
  return m;
}
