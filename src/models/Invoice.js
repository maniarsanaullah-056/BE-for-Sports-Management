import mongoose from 'mongoose';
const {Schema}=mongoose;
export function invoiceModel(db){
  const schema=new Schema({
    invoiceNumber:{type:String,unique:true,required:true},bookingId:{type:Schema.Types.ObjectId,ref:'Booking',unique:true,required:true},
    bookingCode:{type:String,required:true},customer:{name:String,phone:String,email:String},venueName:String,sportName:String,
    date:String,startMin:Number,endMin:Number,hourlyRate:Number,equipment:[{equipmentId:Schema.Types.ObjectId,name:String,qty:Number,rentPrice:Number,_id:false}],
    breakdown:{venueCharge:Number,equipmentCharge:Number,discount:Number,subtotal:Number,tax:Number,total:Number,salesTaxPercent:Number,advancePercent:Number,advance:Number},
    issuedOn:{type:String,required:true},
  },{timestamps:true});
  return db.model('Invoice',schema);
}
