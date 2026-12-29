import mongoose from 'mongoose';
const {Schema}=mongoose;
export function blockModel(db){
  const schema=new Schema({venueId:{type:Schema.Types.ObjectId,ref:'Venue',required:true},date:{type:String,required:true},
    startMin:{type:Number,required:true},endMin:{type:Number,required:true},startAt:{type:Date,required:true},endAt:{type:Date,required:true},
    title:{type:String,required:true},reason:{type:String,default:''},type:{type:String,enum:['maintenance','holiday'],default:'maintenance'}},{timestamps:true});
  schema.index({venueId:1,startAt:1,endAt:1});
  return db.model('Block',schema);
}
