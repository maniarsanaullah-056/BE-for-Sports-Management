import {test,expect} from '@jest/globals';
import {atMinute,dateValid,pktDate,slots,mergeBusy} from '../src/utils/time.js';
import {priceBreakdown,paymentState,taxPortion} from '../src/utils/money.js';
test('Karachi day, half-hour absolute slots and overnight conversion',()=>{
  expect(dateValid('2026-02-30')).toBe(false);
  expect(dateValid('2028-02-29')).toBe(true);
  expect(pktDate(new Date('2026-01-01T20:00:00Z'))).toBe('2026-01-02');
  expect(atMinute('2026-01-01',1500).toISOString()).toBe('2026-01-01T20:00:00.000Z');
  const times=slots(atMinute('2026-01-01',1380),atMinute('2026-01-01',1500));
  expect(mergeBusy(times,atMinute('2026-01-01'))).toEqual([{startMin:1380,endMin:1500}]);
});
test('integer PKR tax, discount, advance, balances and refunds',()=>{
  expect(priceBreakdown(2000,600,690,[{qty:2,rentPrice:100}],200,10,30))
    .toEqual({venueCharge:3000,equipmentCharge:200,discount:200,subtotal:3000,tax:300,total:3300,salesTaxPercent:10,advancePercent:30,advance:990});
  expect(paymentState(3300,'confirmed',1000,100)).toMatchObject({netPaid:900,balanceDue:2400,paymentStatus:'partial'});
  expect(paymentState(3300,'cancelled',1000,100,200)).toMatchObject({balanceDue:0,refundDue:700,paymentStatus:'refund_due'});
  expect(taxPortion(1100,300,3300)).toBe(100);
});
