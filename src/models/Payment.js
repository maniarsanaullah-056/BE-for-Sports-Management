import mongoose from 'mongoose';
const {Schema}=mongoose;
export function paymentModel(db){
  const schema=new Schema({bookingId:{type:Schema.Types.ObjectId,ref:'Booking',required:true,index:true},
    bookingCode:{type:String,required:true},invoiceNumber:{type:String,default:''},
    type:{type:String,enum:['advance','final','refund'],required:true},
    amount:{type:Number,min:1,required:true,validate:Number.isInteger},
    method:{type:String,enum:['cash','bank_transfer','jazzcash','easypaisa'],required:true},
    reference:{type:String,default:''},reason:{type:String,default:''},date:{type:String,required:true},adminId:{type:Schema.Types.ObjectId,ref:'Admin',required:true},
  },{timestamps:{createdAt:true,updatedAt:false}});
  schema.index({date:1,type:1});schema.index({invoiceNumber:1});
  return db.model('Payment',schema);
}
