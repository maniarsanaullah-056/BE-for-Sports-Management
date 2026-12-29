import mongoose from 'mongoose';
const {Schema}=mongoose;
export function slotLockModel(db) {
  const schema=new Schema({
    venueId:{type:Schema.Types.ObjectId,ref:'Venue',required:true},
    slotTime:{type:Date,required:true},
    ownerId:{type:Schema.Types.ObjectId,required:true},
    ownerType:{type:String,enum:['booking','block'],required:true},
  },{timestamps:true});
  schema.index({venueId:1,slotTime:1},{unique:true});
  schema.index({ownerType:1,ownerId:1});
  return db.model('SlotLock',schema);
}
