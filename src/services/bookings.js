import mongoose from 'mongoose';
import { ApiError } from '../utils/http.js';
import { atMinute, weekday, slots, mergeBusy, pktDate } from '../utils/time.js';
import { priceBreakdown, paymentState } from '../utils/money.js';
import { catalogRecord } from '../utils/catalog.js';
const bad = (code,message,status=400)=>new ApiError(status,code,message);
const activeStatuses=['pending','confirmed','completed'];
export async function ensureCounter(Counter,id) {
  try { await Counter.updateOne({_id:id},{$setOnInsert:{value:0}},{upsert:true}); }
  catch(e){if(e.code!==11000)throw e;}
}
export async function nextCode(Counter,id,prefix,pad,session) {
  const row=await Counter.findOneAndUpdate({_id:id},{$inc:{value:1}},{new:true,session});
  return prefix+'-'+id.split(':').at(-1)+'-'+String(row.value).padStart(pad,'0');
}
export function createBookingService(db,models,{clock=()=>new Date()}={}) {
  const {Booking,SlotLock,Counter,Venue,Sport,Equipment,Setting,AuditLog}=models;
  async function prepared(input,{session=null,lock=false,excludeId=null,rateSnapshot=null}={}) {
    const startAt=atMinute(input.date,input.startMin), endAt=atMinute(input.date,input.endMin);
    if(input.startMin>=input.endMin||startAt<clock())throw bad('INVALID_TIME','Choose a future start and end time.');
    const venue=lock?await Venue.findOneAndUpdate({_id:input.venueId,isActive:true},{$inc:{allocationVersion:1}},{new:true,session}):
      await Venue.findOne({_id:input.venueId,isActive:true}).session(session);
    if(!venue)throw bad('VENUE_UNAVAILABLE','Venue is not active or does not exist.',404);
    const sport=await Sport.findOne({_id:input.sportId,isActive:true}).session(session);
    const rate=venue.sports.find(x=>String(x.sportId)===input.sportId);
    if(!sport||!rate)throw bad('SPORT_UNAVAILABLE','This venue does not offer that sport.');
    const hours=venue.weeklyHours[weekday(input.date)];
    if(!hours||hours.closed||input.startMin<hours.openMin||input.endMin>hours.closeMin)
      throw bad('OUTSIDE_VENUE_HOURS','Booking must be inside the venue opening hours.');
    if(input.players>venue.capacity)throw bad('CAPACITY_EXCEEDED','Player count exceeds venue capacity.');
    const lockFilter={venueId:venue._id,slotTime:{$gte:startAt,$lt:endAt}};
    if(excludeId)lockFilter.ownerId={$ne:excludeId};
    if(await SlotLock.exists(lockFilter).session(session))throw bad('SLOT_TAKEN','This time slot is already held.',409);
    const slotTimes=slots(startAt,endAt), equipment=[];
    for(const item of [...input.equipment].sort((a,b)=>a.equipmentId.localeCompare(b.equipmentId))){
      const filter={_id:item.equipmentId,venueId:venue._id,sportId:sport._id,isActive:true};
      const current=lock?await Equipment.findOneAndUpdate(filter,{$inc:{allocationVersion:1}},{new:true,session}):
        await Equipment.findOne(filter).session(session);
      if(!current)throw bad('EQUIPMENT_UNAVAILABLE','Rental equipment does not belong to this venue and sport.');
      const overlapping={status:{$in:activeStatuses},startAt:{$lt:endAt},endAt:{$gt:startAt},'equipment.equipmentId':current._id};
      if(excludeId)overlapping._id={$ne:excludeId};
      const rentals=await Booking.find(overlapping).select('startAt endAt equipment').session(session).lean();
      for(const slot of slotTimes){
        const held=rentals.filter(b=>b.startAt<=slot&&b.endAt>slot).reduce((sum,b)=>sum+b.equipment.filter(e=>String(e.equipmentId)===item.equipmentId).reduce((n,e)=>n+e.qty,0),0);
        if(held+item.qty>current.stock)throw bad('EQUIPMENT_STOCK','Requested rental quantity is unavailable.',409);
      }
      const existing=rateSnapshot?.equipment?.find(e=>String(e.equipmentId)===item.equipmentId);
      equipment.push({equipmentId:current._id,name:existing?.name||current.name,qty:item.qty,rentPrice:existing?.rentPrice??current.rentPrice});
    }
    const setting=await Setting.findOne({singleton:'business'}).session(session);
    if(!setting)throw bad('SETTINGS_UNAVAILABLE','Business settings are not initialized.',503);
    const hourlyRate=rateSnapshot?.hourlyRate??rate.hourlyRate;
    const breakdown=priceBreakdown(hourlyRate,input.startMin,input.endMin,equipment,input.discount??0,
      rateSnapshot?.breakdown.salesTaxPercent??setting.salesTaxPercent,rateSnapshot?.breakdown.advancePercent??setting.advancePercent);
    return {venue,sport,startAt,endAt,slotTimes,equipment,setting,hourlyRate,breakdown};
  }
  async function availability(id,date) {
    const venue=await Venue.findOne({_id:id,isActive:true});
    if(!venue)throw bad('VENUE_UNAVAILABLE','Venue is not active or does not exist.',404);
    const {openMin,closeMin,closed}=venue.weeklyHours[weekday(date)];
    const found=closed?[]:await SlotLock.find({venueId:venue._id,slotTime:{$gte:atMinute(date,openMin),$lt:atMinute(date,closeMin)}}).select('slotTime').lean();
    return {openMin,closeMin,closed,busy:mergeBusy(found.map(l=>l.slotTime),atMinute(date))};
  }
  async function quote(input){return (await prepared(input)).breakdown;}
  async function create(input,adminId) {
    const year=pktDate(clock()).slice(0,4), counter='booking:'+year;
    await ensureCounter(Counter,counter);
    let result;
    try {
      await db.transaction(async session=>{
        const p=await prepared(input,{session,lock:true});
        const bookingCode=await nextCode(Counter,counter,'SP',6,session);
        const id=new mongoose.Types.ObjectId();
        await SlotLock.insertMany(p.slotTimes.map(slotTime=>({venueId:p.venue._id,slotTime,ownerId:id,ownerType:'booking'})),{session,ordered:true});
        const at=clock();
        const [booking]=await Booking.create([{_id:id,bookingCode,customer:{name:input.name,phone:input.phone,email:input.email||''},
          venueId:p.venue._id,venueName:p.venue.name,sportId:p.sport._id,sportName:p.sport.name,date:input.date,startMin:input.startMin,endMin:input.endMin,
          startAt:p.startAt,endAt:p.endAt,players:input.players,equipmentMode:input.equipmentMode,equipment:p.equipment,notes:input.notes||'',
          hourlyRate:p.hourlyRate,breakdown:p.breakdown,status:'pending',statusHistory:[{status:'pending',at,adminId}],
          cancellationPolicy:p.setting.cancellationPolicy,expiresAt:new Date(Number(at)+p.setting.pendingExpiryHours*3600000),
          ...paymentState(p.breakdown.total,'pending')}],{session});
        if(adminId)await AuditLog.create([{adminId,action:'booking.create',entity:'Booking',entityId:id}],{session});
        result=adminId?catalogRecord(booking):{bookingCode,status:'pending',breakdown:p.breakdown};
      });
    } catch(e){if(e.code===11000)throw bad('SLOT_TAKEN','This time slot is already held.',409);throw e;}
    return result;
  }
  async function track({bookingCode,phone}) {
    const row=await Booking.findOne({bookingCode,'customer.phone':phone}).lean();
    if(!row)throw bad('NOT_FOUND','Booking not found.',404);
    const {bookingCode:code,venueName,sportName,date,startMin,endMin,players,status,breakdown,paymentStatus,netPaid,balanceDue,refundDue,cancellationFee}=row;
    return {bookingCode:code,venueName,sportName,date,startMin,endMin,players,status,breakdown,paymentStatus,netPaid,balanceDue,refundDue,cancellationFee};
  }
  return {availability,quote,create,track,prepared,clock};
}
