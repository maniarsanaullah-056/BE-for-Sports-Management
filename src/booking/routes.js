import {z} from 'zod';
import {BookingError,normalizePhone} from './rules.js';
const slug=z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),id=z.string().regex(/^[a-f0-9]{24}$/i);
const duration=z.number().int().min(1).max(12);
const body=z.object({spaceId:id,name:z.string().trim().min(1).max(100),phone:z.string().max(30),
  sport:z.string().trim().toLowerCase().min(1).max(60),players:z.number().int().min(1).max(10000),
  startUtc:z.iso.datetime(),hours:duration,email:z.email().max(254).optional()}).strict();
const alternatives=body.pick({spaceId:true,startUtc:true,hours:true,sport:true,players:true});
const ownerBody=body.extend({source:z.enum(['walk_in','phone'])});
const track=z.object({reference:z.string().trim().toLowerCase().regex(/^[a-f0-9]{32}$/),phone:z.string().max(30)}).strict();
const key=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
export function installBookingRoutes(r,{need,role,limit},service){
  const owner=[need,role('owner')];
  const parse=(schema,v)=>{const result=schema.safeParse(v);if(!result.success)throw new BookingError(400,'Invalid input.');return result.data;};
  const route=(fn)=>async(req,res)=>{try{return await fn(req,res);}catch(e){if(e instanceof BookingError)return res.status(e.status).json({message:e.message});throw e;}};
  r.get('/public/:slug/spaces/:spaceId/availability',route(async(req,res)=>{
    if(!await limit(res,'avail-ip:'+req.ip,100,60000))return;
    const q=parse(z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),hours:z.coerce.number().int().min(1).max(12)}).strict(),req.query);
    res.json(await service.availability(parse(slug,req.params.slug),parse(id,req.params.spaceId),q.day,q.hours));
  }));
  r.get('/public/:slug/alternatives',route(async(req,res)=>{
    if(!await limit(res,'avail-ip:'+req.ip,100,60000))return;
    const query=parse(alternatives.extend({hours:z.coerce.number().int().min(1).max(12),
      players:z.coerce.number().int().min(1).max(10000)}),req.query);
    res.json(await service.alternatives(parse(slug,req.params.slug),query));
  }));
  r.post('/public/:slug/bookings/track',route(async(req,res)=>{
    if(!await limit(res,'track-ip:'+req.ip,15,600000))return;
    const v=parse(track,req.body);
    const row=await service.track(parse(slug,req.params.slug),v.reference,normalizePhone(v.phone));
    return row?res.json({booking:row}):res.status(404).json({message:'Booking number and phone did not match.'});
  }));
  r.post('/public/:slug/bookings',route(async(req,res)=>{
    if(!await limit(res,'book-ip:'+req.ip,10,600000))return;
    const v=parse(body,req.body);
    const requestKey=parse(key,req.get('idempotency-key'));
    const result=await service.reserve(parse(slug,req.params.slug),{...v,phone:normalizePhone(v.phone)},requestKey);
    return res.status(result.replay?200:201).json({booking:result.booking});
  }));
  r.get('/workspace/bookings',...owner,route(async(req,res)=>res.json({bookings:await service.list(req.actor.tenantId)})));
  r.post('/workspace/bookings',...owner,route(async(req,res)=>{
    const v=parse(ownerBody,req.body), requestKey=parse(key,req.get('idempotency-key'));
    const result=await service.ownerReserve(req.actor,{...v,phone:normalizePhone(v.phone)},requestKey);
    res.status(result.replay?200:201).json({booking:result.booking});
  }));
  r.post('/workspace/bookings/:bookingId/status',...owner,route(async(req,res)=>{
    const v=parse(z.object({status:z.enum(['confirmed','declined','cancelled','completed','no_show'])}).strict(),req.body);
    res.json({booking:await service.transition(req.actor,parse(id,req.params.bookingId),v.status)});
  }));
}
