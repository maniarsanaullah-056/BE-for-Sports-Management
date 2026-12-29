import mongoose from 'mongoose';
export function messageModel(db){
  const schema=new mongoose.Schema({name:{type:String,required:true},phone:{type:String,required:true},email:{type:String,default:''},
    subject:{type:String,required:true},message:{type:String,required:true},status:{type:String,enum:['read','unread'],default:'unread'}},{timestamps:true});
  schema.index({status:1,createdAt:-1});
  return db.model('Message',schema);
}
