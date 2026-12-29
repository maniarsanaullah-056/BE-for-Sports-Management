import {ApiError} from '../utils/http.js';
import {catalogRecord,literalSearch,listSort} from '../utils/catalog.js';
export function createInboxService(db,models){
  const {Message,Feedback,AuditLog}=models;
  async function submitMessage(input){
    await Message.create(input);return {message:'Message received.'};
  }
  async function submitFeedback(input){
    await Feedback.create(input);return {status:'pending',message:'Feedback received for review.'};
  }
  async function list(type,query,publicOnly=false){
    const model=type==='messages'?Message:Feedback, filter={};
    if(publicOnly)filter.status='approved';else if(query.status)filter.status=query.status;
    if(query.search){
      const re=literalSearch(query.search), fields=type==='messages'?['name','phone','email','subject','message']:['name','comment'];
      filter.$or=fields.map(k=>({[k]:re}));
    }
    const [rows,total]=await Promise.all([model.find(filter).sort(listSort(query.sort)).skip((query.page-1)*query.limit).limit(query.limit).lean(),model.countDocuments(filter)]);
    return {data:rows.map(row=>publicOnly?{id:String(row._id),name:row.name,rating:row.rating,comment:row.comment,createdAt:row.createdAt}:catalogRecord(row)),
      meta:{page:query.page,limit:query.limit,total}};
  }
  async function update(type,id,input,adminId){
    const model=type==='messages'?Message:Feedback;
    let result;await db.transaction(async session=>{
      const row=await model.findByIdAndUpdate(id,{$set:{status:input.status}},{new:true,session});
      if(!row)throw new ApiError(404,'NOT_FOUND',type==='messages'?'Message not found.':'Feedback not found.');
      await AuditLog.create([{adminId,action:type+'.status',entity:type==='messages'?'Message':'Feedback',entityId:row._id}],{session});
      result=catalogRecord(row);
    });return result;
  }
  return {submitMessage,submitFeedback,list,update};
}
