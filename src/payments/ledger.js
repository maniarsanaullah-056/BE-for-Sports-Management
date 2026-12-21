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

/**
 * Allocate against immutable receipts in posting order. Historical refunds without
 * allocations are reconstructed FIFO, so legacy records still consume credit.
 */
export function allocateRefund(entries, amountMinor) {
  const remaining = new Map();
  function apply(value, refund) {
    let left = value;
    for (const [receiptId, available] of remaining) {
      if (!left) break;
      const used = Math.min(available, left);
      if (!used) continue;
      remaining.set(receiptId, available - used);
      refund.push({ receiptId, amountMinor: used });
      left -= used;
    }
    if (left) throw new BookingError(409, 'Refund exceeds the available receipt amounts.');
    return refund;
  }

  for (const entry of entries) {
    if (entry.kind !== 'refund') {
      remaining.set(String(entry._id), entry.amountMinor);
      continue;
    }
    if (!entry.allocations?.length) {
      apply(entry.amountMinor, []);
      continue;
    }
    let linked = 0;
    for (const part of entry.allocations) {
      const id = String(part.receiptId);
      const available = remaining.get(id) ?? 0;
      if (!Number.isSafeInteger(part.amountMinor) || part.amountMinor <= 0 || part.amountMinor > available) {
        throw new BookingError(409, 'Existing refund allocations need review.');
      }
      remaining.set(id, available - part.amountMinor);
      linked += part.amountMinor;
    }
    if (linked !== entry.amountMinor) {
      throw new BookingError(409, 'Existing refund allocations need review.');
    }
  }
  return apply(amountMinor, []);
}
