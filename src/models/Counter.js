import mongoose from 'mongoose';
export function counterModel(db) {
  return db.model('Counter',new mongoose.Schema({_id:String,value:{type:Number,default:0,required:true}}));
}
