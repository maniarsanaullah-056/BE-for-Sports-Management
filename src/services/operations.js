import mongoose from 'mongoose';
import { ApiError } from '../utils/http.js';
import { catalogRecord, literalSearch, listSort } from '../utils/catalog.js';
import { atMinute,shiftDate,slots } from '../utils/time.js';
import { cancellationFee,enforceTransition,isFinal } from '../utils/booking-state.js';
import { paymentState } from '../utils/money.js';
const missing=label=>new ApiError(404,'NOT_FOUND',label+' not found.');
const slotTaken=()=>new ApiError(409,'SLOT_TAKEN','This time slot is already held.');
function dateFilter(query){const filter={};if(query.from)filter.$gte=query.from;if(query.to)filter.$lte=query.to;return Object.keys(filter).length?filter:null;}
export function createOperationsService(db,models,bookings) {
  const { Booking,Block,SlotLock,Venue,AuditLog,Invoice }=models;
  const now=bookings.clock;
  async function audit(adminId,action,entity,entityId,session){
    if(adminId)await AuditLog.create([{adminId,action,entity,entityId}],{session});
  }
  async function list(model,query,filter){
    const date=dateFilter(query);if(date)filter.date=date;
    if(query.venueId)filter.venueId=query.venueId;
    if(query.search){const re=literalSearch(query.search);filter.$or=model===Booking?
      ['bookingCode','customer.name','customer.phone','venueName','sportName'].map(key=>({[key]:re})):
      ['title','reason'].map(key=>({[key]:re}));}
    const [data,total]=await Promise.all([model.find(filter).sort(listSort(query.sort)).skip((query.page-1)*query.limit).limit(query.limit).lean(),model.countDocuments(filter)]);
    return {data:data.map(catalogRecord),meta:{page:query.page,limit:query.limit,total}};
  }
  async function listBookings(query){const filter={};if(query.status)filter.status=query.status;if(query.paymentStatus)filter.paymentStatus=query.paymentStatus;return list(Booking,query,filter);}
  async function detail(model,id){const found=await model.findById(id).lean();if(!found)throw missing(model===Booking?'Booking':'Block');return catalogRecord(found);}
  async function setStatus(id,input,adminId){
    let result;
    await db.transaction(async session=>{
      const booking=await Booking.findById(id).session(session);
      if(!booking)throw missing('Booking');
      const at=now();enforceTransition(booking.status,input.status,booking.endAt,at);
      booking.status=input.status;
      if(input.status==='cancelled'){
        booking.cancellationFee=cancellationFee(booking,at,input.cancellationFee);
        await SlotLock.deleteMany({ownerType:'booking',ownerId:booking._id},{session});
      }
      Object.assign(booking,paymentState(booking.breakdown.total,booking.status,booking.received,booking.refunded,booking.cancellationFee));
      booking.statusHistory.push({status:booking.status,at,adminId,reason:input.reason||''});
      await booking.save({session});
      await audit(adminId,'booking.status','Booking',id,session);
      result=catalogRecord(booking);
    });
    return result;
  }
  async function reschedule(id,input,adminId){
    let result;
    try {
      await db.transaction(async session=>{
        const booking=await Booking.findById(id).session(session);
        if(!booking)throw missing('Booking');
        if(isFinal(booking.status))throw new ApiError(409,'INVALID_TRANSITION','Final bookings cannot be rescheduled.');
        const venueId=input.venueId||String(booking.venueId), sameVenue=venueId===String(booking.venueId);
        const selection={venueId,sportId:String(booking.sportId),date:input.date,startMin:input.startMin,endMin:input.endMin,players:booking.players,
          equipmentMode:booking.equipmentMode,equipment:booking.equipment.map(e=>({equipmentId:String(e.equipmentId),qty:e.qty})),discount:booking.breakdown.discount};
        const snapshot={hourlyRate:sameVenue?booking.hourlyRate:undefined,breakdown:booking.breakdown,equipment:booking.equipment};
        const p=await bookings.prepared(selection,{session,lock:true,excludeId:booking._id,rateSnapshot:snapshot});
        const oldLocks=await SlotLock.find({ownerType:'booking',ownerId:booking._id}).session(session).lean();
        const desired=new Set(p.slotTimes.map(Number));
        const keep=new Set(oldLocks.filter(l=>sameVenue&&desired.has(Number(l.slotTime))).map(l=>Number(l.slotTime)));
        const obsolete=oldLocks.filter(l=>!sameVenue||!desired.has(Number(l.slotTime))).map(l=>l._id);
        if(obsolete.length)await SlotLock.deleteMany({_id:{$in:obsolete}},{session});
        const additions=p.slotTimes.filter(t=>!keep.has(Number(t)));
        if(additions.length)await SlotLock.insertMany(additions.map(slotTime=>({venueId:p.venue._id,slotTime,ownerType:'booking',ownerId:booking._id})),{session});
        Object.assign(booking,{venueId:p.venue._id,venueName:p.venue.name,date:input.date,startMin:input.startMin,endMin:input.endMin,
          startAt:p.startAt,endAt:p.endAt,hourlyRate:p.hourlyRate,equipment:p.equipment,breakdown:p.breakdown,
          ...paymentState(p.breakdown.total,booking.status,booking.received,booking.refunded,booking.cancellationFee)});
        booking.statusHistory.push({status:booking.status,at:now(),adminId,reason:'Rescheduled'});
        await booking.save({session});
        if(Invoice)await Invoice.updateOne({bookingId:booking._id},{$set:{breakdown:booking.breakdown,venueName:booking.venueName,
          date:booking.date,startMin:booking.startMin,endMin:booking.endMin,hourlyRate:booking.hourlyRate,equipment:booking.equipment}},{session});
        await audit(adminId,'booking.reschedule','Booking',id,session);
        result=catalogRecord(booking);
      });
    }catch(e){if(e.code===11000)throw slotTaken();throw e;}
    return result;
  }
  async function calendar({from,to}){
    const filter={startAt:{$lt:atMinute(shiftDate(to,1))},endAt:{$gt:atMinute(from)}};
    const [bookings,blocks]=await Promise.all([Booking.find(filter).sort({startAt:1}).lean(),Block.find(filter).sort({startAt:1}).lean()]);
    return {bookings:bookings.map(catalogRecord),blocks:blocks.map(catalogRecord)};
  }
  async function blockMutate(id,input,adminId,action){
    let result;
    try {
      await db.transaction(async session=>{
        const existing=id?await Block.findById(id).session(session):null;
        if(id&&!existing)throw missing('Block');
        if(action==='delete'){
          await SlotLock.deleteMany({ownerType:'block',ownerId:id},{session});
          await existing.deleteOne({session});result={id:String(id),deleted:true};
        }else{
          const item={...(existing?.toObject()||{}),...input};
          if(item.startMin>=item.endMin)throw new ApiError(400,'INVALID_TIME','End time must be after start time.');
          item.startAt=atMinute(item.date,item.startMin);item.endAt=atMinute(item.date,item.endMin);
          if(item.startAt<now())throw new ApiError(400,'INVALID_TIME','Choose a future slot.');
          if(!await Venue.findOneAndUpdate({_id:item.venueId},{$inc:{allocationVersion:1}},{session,new:true}))throw missing('Venue');
          const lockFilter={venueId:item.venueId,slotTime:{$gte:item.startAt,$lt:item.endAt}};
          if(id)lockFilter.ownerId={$ne:id};
          if(await SlotLock.exists(lockFilter).session(session))throw slotTaken();
          const ownerId=existing?existing._id:new mongoose.Types.ObjectId();
          const times=slots(item.startAt,item.endAt), desired=new Set(times.map(Number));
          const old=existing?await SlotLock.find({ownerType:'block',ownerId}).session(session).lean():[];
          const sameVenue=existing&&String(existing.venueId)===String(item.venueId);
          const keep=new Set(old.filter(l=>sameVenue&&desired.has(Number(l.slotTime))).map(l=>Number(l.slotTime)));
          const obsolete=old.filter(l=>!sameVenue||!desired.has(Number(l.slotTime))).map(l=>l._id);
          if(obsolete.length)await SlotLock.deleteMany({_id:{$in:obsolete}},{session});
          const additions=times.filter(t=>!keep.has(Number(t)));
          if(additions.length)await SlotLock.insertMany(additions.map(slotTime=>({venueId:item.venueId,slotTime,ownerType:'block',ownerId})),{session});
          const doc=existing?existing.set(item):new Block({...item,_id:ownerId});
          await doc.save({session});result=catalogRecord(doc);
        }
        await audit(adminId,'block.'+action,'Block',result.id,session);
      });
    }catch(e){if(e.code===11000)throw slotTaken();throw e;}
    return result;
  }
  async function expireUnpaid(){
    const at=now(), filter={status:'pending',netPaid:0,$or:[{expiresAt:{$lte:at}},{startAt:{$lte:at}}]};
    const rows=await Booking.find(filter).select('_id').limit(500).lean();
    let count=0;
    for(const {_id} of rows){
      let changed=false;
      await db.transaction(async session=>{
        changed=false;
        const booking=await Booking.findOne({...filter,_id}).session(session);
        if(!booking)return;
        booking.status='cancelled';booking.cancellationFee=0;
        Object.assign(booking,paymentState(booking.breakdown.total,'cancelled',booking.received,booking.refunded,0));
        booking.statusHistory.push({status:'cancelled',at,reason:'Unpaid pending booking expired'});
        await booking.save({session});
        await SlotLock.deleteMany({ownerType:'booking',ownerId:_id},{session});
        changed=true;
      });
      if(changed)count++;
    }
    return count;
  }
  return {listBookings,bookingDetail:id=>detail(Booking,id),setStatus,reschedule,calendar,
    listBlocks:query=>list(Block,query,{}),blockDetail:id=>detail(Block,id),blockMutate,expireUnpaid};
}
