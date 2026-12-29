import {z} from 'zod';
import {objectId} from './catalog.js';
import {dateString} from './booking.js';
export const bookingStatus=z.enum(['pending','confirmed','completed','cancelled']);
export const paymentStatus=z.enum(['unpaid','partial','paid','refund_due']);
const intQuery=(fallback,max)=>z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(max)).prefault(String(fallback));
export const listBase=z.object({page:intQuery(1,100000),limit:intQuery(20,100),search:z.string().trim().max(120).optional(),
  sort:z.enum(['createdAt','-createdAt','date','-date','startAt','-startAt']).default('-createdAt')});
const range={from:dateString.optional(),to:dateString.optional()};
export const rangeCheck=(v,ctx)=>{if(v.from&&v.to&&v.from>v.to)ctx.addIssue({code:'custom',path:['to'],message:'To date must be on or after from date.'});};
export const bookingsList=listBase.extend({...range,status:bookingStatus.optional(),paymentStatus:paymentStatus.optional(),venueId:objectId.optional()}).strict().superRefine(rangeCheck);
export const calendarQuery=z.object({from:dateString,to:dateString}).strict().superRefine((v,ctx)=>{
  rangeCheck(v,ctx);
  if(Date.parse(v.to)-Date.parse(v.from)>366*86400000)ctx.addIssue({code:'custom',path:['to'],message:'Calendar range cannot exceed one year.'});
});
export const statusUpdate=z.object({status:bookingStatus,reason:z.string().trim().max(1000).optional(),
  cancellationFee:z.number().int().min(0).max(1000000000).optional()}).strict().superRefine((v,ctx)=>{
    if(v.cancellationFee!==undefined&&(v.status!=='cancelled'||!v.reason))ctx.addIssue({code:'custom',path:['cancellationFee'],message:'Fee override requires cancellation and a reason.'});
  });
const rangeShape={date:dateString,startMin:z.number().int().min(0).max(1770).multipleOf(30),endMin:z.number().int().min(30).max(1800).multipleOf(30)};
function validMinutes(value,ctx){if(value.startMin>=value.endMin)ctx.addIssue({code:'custom',path:['endMin'],message:'End time must be after start time.'});}
export const reschedule=z.object({venueId:objectId.optional(),...rangeShape}).strict().superRefine(validMinutes);
const block=z.object({venueId:objectId,...rangeShape,title:z.string().trim().min(1).max(120),
  reason:z.string().trim().max(1000).optional(),type:z.enum(['maintenance','holiday']).default('maintenance')}).strict();
export const blockCreate=block.superRefine(validMinutes);
export const blockUpdate=block.omit({type:true}).partial().extend({type:z.enum(['maintenance','holiday']).optional()}).refine(v=>Object.keys(v).length>0,'Provide at least one field.').superRefine((v,ctx)=>{
  if(v.startMin!==undefined&&v.endMin!==undefined)validMinutes(v,ctx);
});
export const blockList=listBase.extend({...range,venueId:objectId.optional()}).strict().superRefine(rangeCheck);
