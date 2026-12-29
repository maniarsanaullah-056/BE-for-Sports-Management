import {ok} from '../utils/http.js';
export function inboxController(service){
  const list=(type,pub=false)=>async(req,res)=>{const r=await service.list(type,req.validQuery,pub);return ok(res,r.data,200,r.meta);};
  return {message:async(req,res)=>ok(res,await service.submitMessage(req.input),201),
    feedback:async(req,res)=>ok(res,await service.submitFeedback(req.input),201),
    publicFeedback:list('feedback',true),messages:list('messages'),adminFeedback:list('feedback'),
    update:type=>async(req,res)=>ok(res,await service.update(type,req.validParams.id,req.input,req.admin._id))};
}
