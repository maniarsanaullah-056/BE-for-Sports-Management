import {Router} from 'express';
import {operationsController} from '../controllers/operations.js';
import {validateBody,validateParams,validateQuery} from '../middlewares/validate.js';
import {idParams} from '../validators/catalog.js';
import {adminBooking} from '../validators/booking.js';
import {bookingsList,calendarQuery,statusUpdate,reschedule,blockCreate,blockUpdate,blockList} from '../validators/operations.js';
export function operationsRouter(service,bookings){
  const router=Router(),c=operationsController(service,bookings);
  router.get('/bookings',validateQuery(bookingsList),c.listBookings);
  router.post('/bookings',validateBody(adminBooking),c.createBooking);
  router.get('/bookings/:id',validateParams(idParams),c.bookingDetail);
  router.patch('/bookings/:id/status',validateParams(idParams),validateBody(statusUpdate),c.status);
  router.patch('/bookings/:id/reschedule',validateParams(idParams),validateBody(reschedule),c.reschedule);
  router.get('/calendar',validateQuery(calendarQuery),c.calendar);
  router.get('/blocks',validateQuery(blockList),c.listBlocks);
  router.post('/blocks',validateBody(blockCreate),c.createBlock);
  router.get('/blocks/:id',validateParams(idParams),c.blockDetail);
  router.patch('/blocks/:id',validateParams(idParams),validateBody(blockUpdate),c.updateBlock);
  router.delete('/blocks/:id',validateParams(idParams),c.removeBlock);
  return router;
}
