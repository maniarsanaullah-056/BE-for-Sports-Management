import mongoose from 'mongoose';
export function feedbackModel(db){
  const schema=new mongoose.Schema({name:{type:String,required:true,default:'Sports Guest'},rating:{type:Number,required:true,min:1,max:5,validate:Number.isInteger},
    comment:{type:String,required:true},status:{type:String,enum:['approved','rejected','pending'],default:'pending'}},{timestamps:true});
  schema.index({status:1,createdAt:-1});
  return db.model('Feedback',schema);
}
