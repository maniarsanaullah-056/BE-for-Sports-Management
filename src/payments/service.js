import {digest} from '../auth/service.js';
import {BookingError} from '../booking/rules.js';
import {summarize,checkEntry} from './ledger.js';
const safe=e=>({id:String(e._id),kind:e.kind,method:e.method,amountMinor:e.amountMinor,currency:e.currency,
  reference:e.reference,reason:e.reason,createdAt:e.createdAt,recordedBy:String(e.recordedBy)});
export function createPaymentService(db,Booking,Payment){
  const bookingFor=async(actor,id,session=null)=>{
    const b=await Booking.findOne({_id:id,tenantId:actor.tenantId}).session(session).lean();
    if(!b)throw new BookingError(404,'Booking not found.');
    if(b.status==='pending'&&+b.expiresAt<=Date.now())b.status='expired';
    return b;
  };
  const read=async(actor,id,session=null)=>{
    const booking=await bookingFor(actor,id,session);
    const entries=await Payment.find({tenantId:actor.tenantId,bookingId:id}).sort({createdAt:1,_id:1}).session(session).lean();
    return {entries:entries.map(safe),totals:summarize(booking,entries)};
  };
  async function record(actor,id,input,key){
    const tenantId=actor.tenantId,requestDigest=digest(JSON.stringify(input));
    const prior=(session=null)=>Payment.findOne({tenantId,bookingId:id,idempotencyKey:key}).select('+requestDigest').session(session).lean();
    const replay=async(old,session=null)=>{
      if(old.requestDigest!==requestDigest)throw new BookingError(409,'Payment key was used for different details.');
      return {...await read(actor,id,session),replay:true};
    };
    try {
      return await db.transaction(async session=>{
        const booking=await bookingFor(actor,id,session);
        const old=await prior(session);
        if(old)return replay(old,session);
        // Mutate the parent in the transaction so all ledger writes and booking lifecycle updates serialize.
        const lock=await Booking.updateOne({_id:id,tenantId},{$inc:{ledgerVersion:1}},{session});
        if(!lock.modifiedCount)throw new BookingError(404,'Booking not found.');
        const before=await read(actor,id,session);
        checkEntry(booking,before.totals,input);
        await Payment.create([{...input,tenantId,bookingId:id,recordedBy:actor.id,currency:booking.currency,idempotencyKey:key,requestDigest}],{session});
        return {...await read(actor,id,session),replay:false};
      });
    } catch(e) {
      if(e.code!==11000)throw e;
      const old=await prior();
      if(old)return replay(old);
      throw new BookingError(409,'Payment already recorded.');
    }
  }
  return {read,record};
}
