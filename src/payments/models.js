import {Schema} from 'mongoose';
export async function initPaymentModel(db){
  const oid=ref=>({type:Schema.Types.ObjectId,ref,required:true});
  const s=new Schema({tenantId:oid('Business'),bookingId:oid('Booking'),recordedBy:oid('User'),
    kind:{type:String,enum:['advance','final','refund'],required:true},
    method:{type:String,enum:['cash','bank_transfer','online_transfer'],required:true},
    amountMinor:{type:Number,min:1,max:1e9,validate:Number.isSafeInteger,required:true},
    currency:{type:String,required:true}, reference:String, reason:String,
    idempotencyKey:{type:String,required:true,select:false}, requestDigest:{type:String,required:true,select:false}
  },{timestamps:true,strict:'throw'});
  s.index({tenantId:1,bookingId:1,idempotencyKey:1},{unique:true});
  s.index({tenantId:1,bookingId:1,createdAt:1});
  const model=db.model('PaymentRecord',s);
  await model.createCollection();await model.createIndexes();return model;
}
