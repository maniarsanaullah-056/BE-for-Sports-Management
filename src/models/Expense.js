import mongoose from 'mongoose';
const {Schema}=mongoose;
export function expenseModel(db){
  const schema=new Schema({title:{type:String,required:true},category:{type:String,required:true},
    amount:{type:Number,min:1,required:true,validate:Number.isInteger},date:{type:String,required:true},
    venueId:{type:Schema.Types.ObjectId,ref:'Venue'},note:{type:String,default:''},isVoid:{type:Boolean,default:false},
  },{timestamps:true});
  schema.index({date:1,isVoid:1});
  return db.model('Expense',schema);
}
