import { z } from 'zod';
import { BookingError } from '../booking/rules.js';
const id=z.string().regex(/^[a-f0-9]{24}$/i);
const key=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
const form=z.object({kind:z.enum(['advance','final','refund']),method:z.enum(['cash','bank_transfer','online_transfer']),
  amountMinor:z.number().int().min(1).max(1e9),paidAt:z.iso.datetime({offset:true}).optional(),reference:z.string().trim().max(100).optional(),reason:z.string().trim().max(300).optional()}).strict();
const page=z.object({after:id.optional(),limit:z.coerce.number().int().min(1).max(100).optional()}).strict();
const range=z.object({from:z.iso.datetime({offset:true}).optional(),to:z.iso.datetime({offset:true}).optional()}).strict();
export function installPaymentRoutes(r,{need,role},service){
  const owner=[need,role('owner')];
  const parse=(schema,value)=>{const p=schema.safeParse(value);if(!p.success)throw new BookingError(400,'Invalid payment input.');return p.data;};
  const handle=fn=>async(req,res)=>{try{return await fn(req,res);}catch(e){if(e instanceof BookingError)return res.status(e.status).json({message:e.message});throw e;}};
  r.get('/workspace/overview/collections',...owner,handle(async(req,res)=>res.json(
    await service.collections(req.actor,parse(range,req.query))
  )));
  const route='/workspace/bookings/:bookingId/payments';
  r.get(route,...owner,handle(async(req,res)=>res.json(await service.read(req.actor,parse(id,req.params.bookingId),parse(page,req.query)))));
  r.post(route,...owner,handle(async(req,res)=>{
    const out=await service.record(req.actor,parse(id,req.params.bookingId),parse(form,req.body),parse(key,req.get('idempotency-key')));
    const {replay,...result}=out;
    return res.status(replay?200:201).json(result);
  }));
}
