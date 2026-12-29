import { ok } from '../utils/http.js';
export function publicBookingController(service){
  return {
    availability:async(req,res)=>ok(res,await service.availability(req.validParams.id,req.validQuery.date)),
    quote:async(req,res)=>ok(res,await service.quote(req.input)),
    create:async(req,res)=>ok(res,await service.create(req.input),201),
    track:async(req,res)=>ok(res,await service.track(req.input)),
  };
}
