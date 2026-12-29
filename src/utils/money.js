import { ApiError } from './http.js';
export function priceBreakdown(hourlyRate, startMin, endMin, equipment, discount, salesTaxPercent, advancePercent) {
  const venueCharge=Math.round(hourlyRate*(endMin-startMin)/60);
  const equipmentCharge=equipment.reduce((sum,item)=>sum+item.qty*item.rentPrice,0);
  if(discount>venueCharge+equipmentCharge)throw new ApiError(400,'INVALID_DISCOUNT','Discount cannot exceed the charges.');
  const subtotal=venueCharge+equipmentCharge-discount;
  const tax=Math.round(subtotal*salesTaxPercent/100);
  const total=subtotal+tax;
  if(!Number.isSafeInteger(total))throw new ApiError(400,'INVALID_AMOUNT','Amount is too large.');
  return {venueCharge,equipmentCharge,discount,subtotal,tax,total,salesTaxPercent,advancePercent,advance:Math.round(total*advancePercent/100)};
}
export function paymentState(total, status, received=0, refunded=0, cancellationFee=0) {
  const netPaid=received-refunded;
  const balanceDue=status==='cancelled'?0:Math.max(total-netPaid,0);
  const refundDue=status==='cancelled'?Math.max(netPaid-cancellationFee,0):Math.max(netPaid-total,0);
  const paymentStatus=refundDue>0?'refund_due':netPaid<=0&&(balanceDue>0||status==='cancelled')?'unpaid':balanceDue>0?'partial':'paid';
  return {received,refunded,netPaid,balanceDue,refundDue,paymentStatus};
}
export const taxPortion = (netPaid,tax,total) => total>0?netPaid*tax/total:0;
