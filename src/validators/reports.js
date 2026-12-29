import {z} from 'zod';
import {dateString} from './booking.js';
import {rangeCheck} from './operations.js';
const range=z.object({from:dateString.optional(),to:dateString.optional(),groupBy:z.enum(['day','week','month']).default('day')});
const check=(v,ctx)=>{
  rangeCheck(v,ctx);
  if(v.from&&v.to&&Date.parse(v.to)-Date.parse(v.from)>366*5*86400000)
    ctx.addIssue({code:'custom',path:['to'],message:'Report range cannot exceed five years.'});
};
export const reportQuery=range.strict().superRefine(check);
export const exportQuery=range.extend({type:z.enum(['bookings','payments','refunds','expenses','summary','revenue','venues','sports'])}).strict().superRefine(check);
