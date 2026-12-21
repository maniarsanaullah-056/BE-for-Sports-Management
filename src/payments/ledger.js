import {BookingError} from '../booking/rules.js';
const ended=new Set(['cancelled','declined','expired']);
export function summarize(booking, entries) {
  const receivedMinor=entries.filter(e=>e.kind!=='refund').reduce((n,e)=>n+e.amountMinor,0);
  const refundedMinor=entries.filter(e=>e.kind==='refund').reduce((n,e)=>n+e.amountMinor,0);
  const netMinor=receivedMinor-refundedMinor;
  const dueMinor=ended.has(booking.status)?0:Math.max(0,booking.quotedMinor-netMinor);
  const creditMinor=ended.has(booking.status)?netMinor:Math.max(0,netMinor-booking.quotedMinor);
  return {quotedMinor:booking.quotedMinor,receivedMinor,refundedMinor,netMinor,dueMinor,creditMinor,currency:booking.currency};
}
export function checkEntry(booking,totals,input){
  if(input.kind==='refund'){
    if(!input.reason?.trim())throw new BookingError(400,'Refund reason is required.');
    if(input.amountMinor>Math.min(totals.netMinor,totals.creditMinor))throw new BookingError(409,'Refund exceeds the eligible amount.');
  }else if(ended.has(booking.status))throw new BookingError(409,'Cannot add a receipt to a closed booking.');
}
