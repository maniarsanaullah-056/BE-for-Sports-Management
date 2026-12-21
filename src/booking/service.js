import {randomBytes} from 'node:crypto';
import {digest} from '../auth/service.js';
import {BookingError,HOUR,local,openFor,slotStarts,allowedTransition} from './rules.js';

const bookingSummary=b=>({ reference:b.reference,status:b.status,spaceName:b.spaceName,venueName:b.venueName,startUtc:b.startUtc,endUtc:b.endUtc,
  timezone:b.timezone,sport:b.sport,players:b.players,quotedMinor:b.quotedMinor,currency:b.currency,holdExpiresAt:b.expiresAt });
export function createBookingService(conn,{Booking,SlotClaim},{Space,Venue},{Business},{holdMinutes=30,clock=()=>new Date()}={}){
  async function lookup(slug,spaceId,session=null){
    const business=await Business.findOne({slug,status:'active'}).session(session).lean();
    if(!business)throw new BookingError(404,'Venue business not found.');
    const space=await Space.findOne({_id:spaceId,tenantId:business._id,active:true}).session(session).lean();
    if(!space)throw new BookingError(404,'Space not found.');
    const venue=await Venue.findOne({_id:space.venueId,tenantId:business._id,active:true}).session(session).lean();
    if(!venue)throw new BookingError(404,'Venue not found.');
    return {tenantId:business._id,space,venue};
  }
  return {
    async availability(slug,spaceId,day,hours){
      const {tenantId,space,venue}=await lookup(slug,spaceId),now=clock();
      const timestamp=Date.parse(day+'T00:00:00.000Z');
      if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==day)throw new BookingError(400,'Invalid date.');
      const from=timestamp-15*HOUR,to=timestamp+39*HOUR;
      const records=await SlotClaim.find({tenantId,spaceId,slotStartUtc:{$gte:new Date(from),$lte:new Date(to+12*HOUR)},
        $or:[{expiresAt:{$exists:false}},{expiresAt:{$gt:now}}]}).select('slotStartUtc').lean();
      const taken=new Set(records.map(x=>+x.slotStartUtc)), slots=[];
      for(let at=from;at<=to;at+=HOUR/4){
        const d=new Date(at);
        if(local(d,venue.timezone).date===day&&openFor(space,venue.timezone,d,hours,now)&&slotStarts(d,hours).every(h=>!taken.has(+h)))slots.push(d.toISOString());
      }
      return {spaceId,timezone:venue.timezone,day,slots};
    },
    async reserve(slug,input,key){
      const phone=input.phone;
      const requestDigest=digest(JSON.stringify({...input,phone}));
      const known=await Business.findOne({slug,status:'active'}).select('_id').lean();
      if(!known)throw new BookingError(404,'Venue business not found.');
      const existing=async()=>Booking.findOne({tenantId:known._id,idempotencyKey:key}).select('+requestDigest').lean();
      const match=(row)=>{
        if(row.requestDigest!==requestDigest)throw new BookingError(409,'Booking key was already used with different details.');
        return { booking:bookingSummary(row), replay:true };
      };
      const prior=await existing();if(prior)return match(prior);
      try{
        return await conn.transaction(async session=>{
          const now=clock(),{tenantId,space,venue}=await lookup(slug,input.spaceId,session);
          if(String(tenantId)!==String(known._id))throw new BookingError(409,'Venue changed; refresh and retry.');
          const prev=await Booking.findOne({tenantId,idempotencyKey:key}).select('+requestDigest').session(session).lean();
          if(prev)return match(prev);
          const start=new Date(input.startUtc);
          if(!space.sports.includes(input.sport)||input.players<space.minPlayers||input.players>space.maxPlayers)
            throw new BookingError(400,'Sport or player count is not allowed for this space.');
          if(!openFor(space,venue.timezone,start,input.hours,now))throw new BookingError(409,'This space is not available for the selected time.');
          const starts=slotStarts(start,input.hours);
          const expired=await SlotClaim.find({tenantId,spaceId:space._id,slotStartUtc:{$in:starts},expiresAt:{$lte:now}}).session(session).lean();
          for(const bookingId of [...new Set(expired.map(x=>String(x.bookingId)))]){
            const outcome=await Booking.updateOne({_id:bookingId,tenantId,status:'pending',expiresAt:{$lte:now}},{$set:{status:'expired'}},{session});
            if(outcome.modifiedCount)await SlotClaim.deleteMany({tenantId,bookingId},{session});
          }
          // Serialize schedule edits and booking creation against the space record.
          const locked=await Space.updateOne({_id:space._id,tenantId,active:true,scheduleVersion:space.scheduleVersion},{$inc:{scheduleVersion:1}},{session});
          if(!locked.modifiedCount)throw new BookingError(409,'This space changed. Refresh and retry.');
          const expiresAt=new Date(+now+holdMinutes*60_000);
          const [row]=await Booking.create([{tenantId,spaceId:space._id,venueId:venue._id,reference:randomBytes(16).toString('hex'),
            idempotencyKey:key,requestDigest,customerName:input.name,phone,timezone:venue.timezone,sport:input.sport,players:input.players,
            startUtc:start,endUtc:new Date(+start+input.hours*HOUR),status:'pending',expiresAt,
            quotedMinor:space.hourlyRateMinor*input.hours,currency:space.currency,spaceName:space.name,venueName:venue.name}],{session});
          await SlotClaim.insertMany(starts.map(slotStartUtc=>({tenantId,spaceId:space._id,bookingId:row._id,slotStartUtc,expiresAt})),{session});
          return {booking:bookingSummary(row),replay:false};
        });
      } catch(e){
        if(e.code!==11000)throw e;
        const row=await existing();if(row)return match(row);
        throw new BookingError(409,'This space is already booked. Choose another space, time, or date.');
      }
    },
    async track(slug,reference,phone){
      const business=await Business.findOne({slug,status:'active'}).select('_id').lean();
      if(!business)return null;
      const row=await Booking.findOne({tenantId:business._id,reference,phone}).lean();
      if(!row)return null;
      const status=row.status==='pending'&&+row.expiresAt<=+clock()?'expired':row.status;
      return {reference,status,venueName:row.venueName,spaceName:row.spaceName,startUtc:row.startUtc,endUtc:row.endUtc,timezone:row.timezone};
    },
    async list(tenantId){
      const now=clock();
      const rows=await Booking.find({tenantId}).sort({startUtc:-1}).limit(200).lean();
      return rows.map(b=>({...bookingSummary(b),id:String(b._id),customerName:b.customerName,status:b.status==='pending'&&+b.expiresAt<=+now?'expired':b.status}));
    },
    async transition(actor,id,next){
      return conn.transaction(async session=>{
        const now=clock(),tenantId=actor.tenantId,row=await Booking.findOne({_id:id,tenantId}).session(session);
        if(!row)throw new BookingError(404,'Booking not found.');
        if(!allowedTransition(row.status,next,row,now)){
          if(next==='completed'&&+now<+row.endUtc)throw new BookingError(409,'Complete this booking after the scheduled end time.');
          throw new BookingError(409,'Booking status change is not allowed.');
        }
        row.status=next;
        if(next==='confirmed'){await SlotClaim.updateMany({tenantId,bookingId:id},{$unset:{expiresAt:1}},{session});row.expiresAt=undefined;}
        if(['cancelled','declined'].includes(next)){await SlotClaim.deleteMany({tenantId,bookingId:id},{session});row.expiresAt=undefined;}
        if(next==='completed'){row.completedAt=now;row.completedBy=actor.id;}
        await row.save({session});return bookingSummary(row);
      });
    }
  };
}
