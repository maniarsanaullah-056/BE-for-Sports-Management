import {ok} from '../utils/http.js';
export function operationsController(service,bookings){
  const list=method=>async(req,res)=>{const r=await service[method](req.validQuery);return ok(res,r.data,200,r.meta);};
  return {
    listBookings:list('listBookings'),listBlocks:list('listBlocks'),
    bookingDetail:async(req,res)=>ok(res,await service.bookingDetail(req.validParams.id)),
    blockDetail:async(req,res)=>ok(res,await service.blockDetail(req.validParams.id)),
    createBooking:async(req,res)=>ok(res,await bookings.create(req.input,req.admin._id),201),
    status:async(req,res)=>ok(res,await service.setStatus(req.validParams.id,req.input,req.admin._id)),
    reschedule:async(req,res)=>ok(res,await service.reschedule(req.validParams.id,req.input,req.admin._id)),
    calendar:async(req,res)=>ok(res,await service.calendar(req.validQuery)),
    createBlock:async(req,res)=>ok(res,await service.blockMutate(null,req.input,req.admin._id,'create'),201),
    updateBlock:async(req,res)=>ok(res,await service.blockMutate(req.validParams.id,req.input,req.admin._id,'update')),
    removeBlock:async(req,res)=>ok(res,await service.blockMutate(req.validParams.id,{},req.admin._id,'delete')),
  };
}
