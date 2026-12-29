import {ApiError} from './http.js';
const transitions={pending:['confirmed','cancelled'],confirmed:['completed','cancelled'],completed:[],cancelled:[]};
export function enforceTransition(current,next,endAt,now){
  if(!transitions[current].includes(next))throw new ApiError(409,'INVALID_TRANSITION','Booking status cannot be changed this way.');
  if(next==='completed'&&now<endAt)throw new ApiError(409,'TOO_EARLY_TO_COMPLETE','Booking cannot complete before its end time.');
}
export function cancellationFee(booking,now,override){
  if(override!==undefined){
    if(override>booking.breakdown.total)throw new ApiError(400,'INVALID_CANCELLATION_FEE','Fee cannot exceed the booking total.');
    return override;
  }
  return Number(booking.startAt)-Number(now)>=booking.cancellationPolicy.freeBeforeHours*3600000?0:
    Math.round(booking.breakdown.advance*booking.cancellationPolicy.lateAdvancePercent/100);
}
export const isFinal=status=>['completed','cancelled'].includes(status);
