import { z } from 'zod';
import { objectId } from './catalog.js';
import { dateValid } from '../utils/time.js';
export const dateString=z.string().refine(dateValid,'Use a valid YYYY-MM-DD date.');
export const phone=z.string().trim().min(7).max(30).regex(/^\+?[\d\s()-]+$/)
  .transform(value=>{const p=value.replace(/\D/g,'');return p.startsWith('92')&&p.length===12?'0'+p.slice(2):p;})
  .pipe(z.string().min(7).max(15));
export const guestFields={name:z.string().trim().min(1).max(120),phone,
  email:z.string().trim().email().max(254).optional(),notes:z.string().trim().max(2000).optional()};
const selection=z.object({venueId:objectId,sportId:objectId,date:dateString,
  startMin:z.number().int().min(0).max(1770).multipleOf(30),endMin:z.number().int().min(30).max(1800).multipleOf(30),
  players:z.number().int().min(1).max(10000),equipmentMode:z.enum(['own','rent']),
  equipment:z.array(z.object({equipmentId:objectId,qty:z.number().int().min(1).max(100000)}).strict()).max(50).default([])});
function checks(value,ctx) {
  if(value.startMin>=value.endMin)ctx.addIssue({code:'custom',path:['endMin'],message:'End time must be after start time.'});
  if(value.equipmentMode==='own'&&value.equipment.length)ctx.addIssue({code:'custom',path:['equipment'],message:'Own equipment cannot include rental items.'});
  if(value.equipmentMode==='rent'&&!value.equipment.length)ctx.addIssue({code:'custom',path:['equipment'],message:'Select at least one rental item.'});
  if(new Set(value.equipment.map(e=>e.equipmentId)).size!==value.equipment.length)
    ctx.addIssue({code:'custom',path:['equipment'],message:'Each rental item must be unique.'});
}
export const publicBooking=selection.extend(guestFields).strict().superRefine(checks);
export const adminBooking=selection.extend({...guestFields,discount:z.number().int().min(0).max(100000000).default(0)}).strict().superRefine(checks);
export const quote=selection.extend({...guestFields,name:guestFields.name.optional(),phone:phone.optional()}).strict().superRefine(checks);
export const track=z.object({bookingCode:z.string().trim().toUpperCase().regex(/^SP-\d{4}-\d{6,}$/),phone}).strict();
export const availabilityQuery=z.object({date:dateString}).strict();
