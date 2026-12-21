import { Schema } from 'mongoose';
const oid=(ref)=>({type:Schema.Types.ObjectId,ref,required:true});
export async function initBookingModels(conn) {
  const schema=new Schema({
    tenantId:oid('Business'),venueId:oid('Venue'),spaceId:oid('Space'),
    reference:{type:String,required:true},idempotencyKey:{type:String,required:true,select:false},requestDigest:{type:String,required:true,select:false},
    customerId:{type:Schema.Types.ObjectId,ref:'Customer'},createdVia:{type:String,enum:['guest','walk_in','phone'],default:'guest'},createdBy:{type:Schema.Types.ObjectId,ref:'User'},
    customerName:{type:String,required:true},phone:{type:String,required:true,select:false},timezone:{type:String,required:true},
    sport:{type:String,required:true},players:{type:Number,required:true},startUtc:{type:Date,required:true},endUtc:{type:Date,required:true},
    status:{type:String,enum:['pending','confirmed','cancelled','declined','expired','completed','no_show'],required:true},
    expiresAt:Date,noShowAt:Date,noShowBy:{type:Schema.Types.ObjectId,ref:'User'},completedAt:Date,completedBy:{type:Schema.Types.ObjectId,ref:'User'},
    ledgerVersion:{type:Number,default:0,select:false},
    quotedMinor:{type:Number,required:true},currency:{type:String,required:true},spaceName:String,venueName:String
  },{timestamps:true,strict:'throw'});
  schema.index({tenantId:1,reference:1},{unique:true});
  schema.index({tenantId:1,idempotencyKey:1},{unique:true});
  schema.index({tenantId:1,spaceId:1,startUtc:1});
  schema.index({tenantId:1,status:1,expiresAt:1});
  schema.index({status:1,expiresAt:1});
  const claim=new Schema({tenantId:oid('Business'),spaceId:oid('Space'),bookingId:{type:Schema.Types.ObjectId,ref:'Booking'},timeBlockId:{type:Schema.Types.ObjectId,ref:'TimeBlock'},slotStartUtc:{type:Date,required:true},expiresAt:Date},{timestamps:true});
  claim.index({tenantId:1,spaceId:1,slotStartUtc:1},{unique:true});
  claim.index({tenantId:1,bookingId:1});
  claim.index({tenantId:1,timeBlockId:1});
  schema.index({tenantId:1,customerId:1,startUtc:-1});
  const customer=new Schema({
    tenantId:oid('Business'),name:{type:String,required:true,maxlength:100},phone:{type:String,required:true},
    email:{type:String,maxlength:254}
  },{timestamps:true,strict:'throw'});
  customer.index({tenantId:1,phone:1},{unique:true});
  const timeBlock=new Schema({
    tenantId:oid('Business'),venueId:oid('Venue'),spaceId:oid('Space'),createdBy:oid('User'),
    startUtc:{type:Date,required:true},endUtc:{type:Date,required:true},reason:{type:String,required:true,maxlength:200},
    cancelledAt:Date,cancelledBy:{type:Schema.Types.ObjectId,ref:'User'}
  },{timestamps:true,strict:'throw'});
  timeBlock.index({tenantId:1,spaceId:1,startUtc:1});
  const m={Booking:conn.model('Booking',schema),SlotClaim:conn.model('SlotClaim',claim),
    Customer:conn.model('Customer',customer),TimeBlock:conn.model('TimeBlock',timeBlock)};
  for(const model of Object.values(m)){await model.createCollection();await model.createIndexes();}
  return m;
}
