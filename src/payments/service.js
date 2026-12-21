import {Types} from 'mongoose';
import {digest} from '../auth/service.js';
import {BookingError} from '../booking/rules.js';
import {allocateRefund,summarize,checkEntry} from './ledger.js';

const safe=e=>({id:String(e._id),kind:e.kind,method:e.method,amountMinor:e.amountMinor,currency:e.currency,
  reference:e.reference,reason:e.reason,createdAt:e.createdAt,paidAt:e.paidAt??e.createdAt,recordedBy:String(e.recordedBy),
  status:e.kind==='refund'?'settled':'verified',
  allocations:(e.allocations??[]).map(x=>({receiptId:String(x.receiptId),amountMinor:x.amountMinor}))});

export function createPaymentService(db,Booking,Payment,{clock=()=>new Date()}={}){
  const bookingFor=async(actor,id,session=null)=>{
    const b=await Booking.findOne({_id:id,tenantId:actor.tenantId}).session(session).lean();
    if(!b)throw new BookingError(404,'Booking not found.');
    if(b.status==='pending'&&+b.expiresAt<=+clock())b.status='expired';
    return b;
  };
  const scope=booking=>({tenantId:booking.tenantId,bookingId:booking._id});
  const totalsFor=async(booking,session=null)=>{
    const query=Payment.aggregate([{$match:scope(booking)},{$group:{_id:'$kind',amountMinor:{$sum:'$amountMinor'}}}]);
    if(session) query.session(session);
    const entries=await query;
    return summarize(booking,entries.map(x=>({kind:x._id,amountMinor:x.amountMinor})));
  };
  const read=async(actor,id,{limit=50,after}={},session=null)=>{
    const booking=await bookingFor(actor,id,session);
    const filter=scope(booking);
    if(after)filter._id={$gt:new Types.ObjectId(after)};
    const rows=await Payment.find(filter).sort({_id:1}).limit(limit+1).session(session).lean();
    const entries=rows.slice(0,limit).map(safe);
    const hasMore=rows.length>limit;
    return {entries,totals:await totalsFor(booking,session),hasMore,nextCursor:hasMore?entries.at(-1).id:null};
  };
  async function record(actor,id,input,key){
    const tenantId=actor.tenantId,requestDigest=digest(JSON.stringify(input));
    const prior=(session=null)=>Payment.findOne({tenantId,bookingId:id,idempotencyKey:key}).select('+requestDigest').session(session).lean();
    const replay=async(old,session=null)=>{
      if(old.requestDigest!==requestDigest)throw new BookingError(409,'Payment key was used for different details.');
      return {...await read(actor,id,{},session),recordedEntry:safe(old),replay:true};
    };
    const now=clock();
    const paidAt=input.paidAt?new Date(input.paidAt):now;
    if(!Number.isFinite(+paidAt)||+paidAt>+now)throw new BookingError(400,'Payment date cannot be in the future.');

    try {
      return await db.transaction(async session=>{
        const booking=await bookingFor(actor,id,session);
        const old=await prior(session);
        if(old)return replay(old,session);
        // Serialize refunds, receipt writes and booking lifecycle changes.
        const lock=await Booking.findOneAndUpdate({_id:id,tenantId},{$inc:{ledgerVersion:1}},{session,new:true})
          .select('+ledgerVersion').lean();
        if(!lock)throw new BookingError(404,'Booking not found.');
        const before=await totalsFor(booking,session);
        checkEntry(booking,before,input);
        let allocations;
        if(input.kind==='refund'){
          const history=await Payment.find(scope(booking)).select('kind amountMinor allocations ledgerSequence createdAt')
            .sort({ledgerSequence:1,createdAt:1,_id:1}).session(session).lean();
          allocations=allocateRefund(history,input.amountMinor);
        }
        const [entry]=await Payment.create([{...input,paidAt,allocations,ledgerSequence:lock.ledgerVersion,tenantId,bookingId:id,
          recordedBy:actor.id,currency:booking.currency,idempotencyKey:key,requestDigest}],{session});
        return {...await read(actor,id,{},session),recordedEntry:safe(entry),replay:false};
      });
    } catch(e) {
      if(e.code!==11000)throw e;
      const old=await prior();
      if(old)return replay(old);
      throw new BookingError(409,'Payment already recorded.');
    }
  }
  async function collections(actor,range={}){
    const now=clock();
    const defaultFrom=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
    const from=range.from?new Date(range.from):defaultFrom;
    const to=range.to?new Date(range.to):new Date(+from+86_400_000);
    if(!Number.isFinite(+from)||!Number.isFinite(+to)||+to<=+from||+to-+from>31*86_400_000){
      throw new BookingError(400,'Select a collections period of up to 31 days.');
    }
    const tenantId=new Types.ObjectId(actor.tenantId);
    const inRange={$gte:from,$lt:to};
    const [payments,bookings]=await Promise.all([
      Payment.aggregate([
        {$match:{tenantId,$or:[{paidAt:inRange},{paidAt:{$exists:false},createdAt:inRange}]}},
        {$group:{_id:{currency:'$currency',method:'$method'},
          receivedMinor:{$sum:{$cond:[{$ne:['$kind','refund']},'$amountMinor',0]}},
          refundedMinor:{$sum:{$cond:[{$eq:['$kind','refund']},'$amountMinor',0]}}}},
        {$sort:{'_id.currency':1,'_id.method':1}}
      ]),
      Booking.aggregate([
        {$match:{tenantId,startUtc:inRange}},
        {$group:{_id:{$cond:[{$and:[{$eq:['$status','pending']},{$lte:['$expiresAt',now]}]},'expired','$status']},
          count:{$sum:1}}}
      ])
    ]);
    const methods=payments.map(p=>({...p._id,receivedMinor:p.receivedMinor,refundedMinor:p.refundedMinor,
      netMinor:p.receivedMinor-p.refundedMinor}));
    const currencyTotals=new Map();
    for(const p of methods){
      const sum=currencyTotals.get(p.currency)??{currency:p.currency,receivedMinor:0,refundedMinor:0,netMinor:0};
      sum.receivedMinor+=p.receivedMinor;sum.refundedMinor+=p.refundedMinor;sum.netMinor+=p.netMinor;
      currencyTotals.set(p.currency,sum);
    }
    return {from,to,methods,totals:[...currencyTotals.values()],bookingsByStatus:Object.fromEntries(bookings.map(x=>[x._id,x.count]))};
  }
  return {read,record,collections};
}
