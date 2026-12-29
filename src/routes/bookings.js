import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../utils/http.js';
import { validateBody,validateParams,validateQuery } from '../middlewares/validate.js';
import { idParams } from '../validators/catalog.js';
import { publicBooking,quote,track,availabilityQuery } from '../validators/booking.js';
import { publicBookingController } from '../controllers/bookings.js';
export const publicLimit=(limit)=>rateLimit({windowMs:15*60000,limit,standardHeaders:'draft-7',legacyHeaders:false,
  handler:(_req,_res,next)=>next(new ApiError(429,'RATE_LIMITED','Too many requests. Try again later.'))});
export function publicBookingRouter(service){
  const router=Router(), c=publicBookingController(service);
  router.get('/venues/:id/availability',validateParams(idParams),validateQuery(availabilityQuery),c.availability);
  router.post('/bookings/quote',publicLimit(60),validateBody(quote),c.quote);
  router.post('/bookings',publicLimit(15),validateBody(publicBooking),c.create);
  router.post('/bookings/track',publicLimit(30),validateBody(track),c.track);
  return router;
}
