import mongoose from 'mongoose';
const {Schema}=mongoose;
const money={type:Number,required:true,min:0,validate:Number.isInteger};
const customer=new Schema({name:{type:String,required:true},phone:{type:String,required:true},email:{type:String,default:''}},{_id:false});
const line=new Schema({equipmentId:{type:Schema.Types.ObjectId,ref:'Equipment',required:true},name:{type:String,required:true},
  qty:{type:Number,required:true,min:1,validate:Number.isInteger},rentPrice:money},{_id:false});
const breakdown=new Schema({venueCharge:money,equipmentCharge:money,discount:money,subtotal:money,tax:money,total:money,
  salesTaxPercent:{type:Number,required:true,min:0,max:100},advancePercent:{type:Number,required:true,min:0,max:100},advance:money},{_id:false});
const history=new Schema({status:{type:String,enum:['pending','confirmed','completed','cancelled'],required:true},
  at:{type:Date,required:true},adminId:{type:Schema.Types.ObjectId,ref:'Admin'},reason:{type:String,default:''}},{_id:false});
export function bookingModel(db) {
  const schema=new Schema({
    bookingCode:{type:String,required:true,unique:true},customer:{type:customer,required:true},
    venueId:{type:Schema.Types.ObjectId,ref:'Venue',required:true},venueName:{type:String,required:true},
    sportId:{type:Schema.Types.ObjectId,ref:'Sport',required:true},sportName:{type:String,required:true},
    date:{type:String,required:true},startMin:{type:Number,required:true},endMin:{type:Number,required:true},
    startAt:{type:Date,required:true},endAt:{type:Date,required:true},
    players:{type:Number,required:true,min:1},equipmentMode:{type:String,enum:['own','rent'],required:true},equipment:{type:[line],default:[]},
    notes:{type:String,default:''},hourlyRate:money,breakdown:{type:breakdown,required:true},
    status:{type:String,enum:['pending','confirmed','completed','cancelled'],default:'pending',required:true},
    statusHistory:{type:[history],required:true},cancellationFee:{...money,default:0},
    cancellationPolicy:{freeBeforeHours:{type:Number,required:true},lateAdvancePercent:{type:Number,required:true}},
    expiresAt:{type:Date,required:true},received:{...money,default:0},refunded:{...money,default:0},netPaid:{...money,default:0},
    balanceDue:money,refundDue:{...money,default:0},paymentStatus:{type:String,enum:['unpaid','partial','paid','refund_due'],required:true},
    allocationVersion:{type:Number,default:0,select:false},
  },{timestamps:true});
  schema.index({'customer.phone':1});
  schema.index({status:1,startAt:1,expiresAt:1});
  schema.index({venueId:1,startAt:1,endAt:1,status:1});
  schema.index({'equipment.equipmentId':1,startAt:1,endAt:1,status:1});
  schema.index({date:1,status:1,paymentStatus:1});
  return db.model('Booking',schema);
}
