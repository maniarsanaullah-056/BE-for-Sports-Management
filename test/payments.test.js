import assert from 'node:assert/strict';
import {test} from 'node:test';
import {allocateRefund,checkEntry,summarize} from '../src/payments/ledger.js';
const b={status:'confirmed',quotedMinor:400000,currency:'PKR'};
test('manual advance leaves balance and an overpayment creates refundable credit',()=>{
  assert.equal(summarize(b,[{kind:'advance',amountMinor:100000}]).dueMinor,300000);
  const entries=[{kind:'advance',amountMinor:100000},{kind:'final',amountMinor:350000}];
  const totals=summarize(b,entries);
  assert.equal(totals.creditMinor,50000);
  assert.throws(()=>checkEntry(b,totals,{kind:'refund',amountMinor:50001,reason:'Overpayment'}),/eligible/);
  assert.throws(()=>checkEntry(b,totals,{kind:'refund',amountMinor:50000}),/reason/);
  assert.doesNotThrow(()=>checkEntry(b,totals,{kind:'refund',amountMinor:50000,reason:'Overpayment'}));
  assert.equal(summarize(b,[...entries,{kind:'refund',amountMinor:50000}]).dueMinor,0);
});
test('cancelled bookings show no remaining due and only settled receipts are refundable',()=>{
  const closed={...b,status:'cancelled'};
  const totals=summarize(closed,[{kind:'advance',amountMinor:100000},{kind:'refund',amountMinor:30000}]);
  assert.equal(totals.dueMinor,0);assert.equal(totals.creditMinor,70000);
  assert.throws(()=>checkEntry(closed,totals,{kind:'final',amountMinor:1}),/closed/);
  assert.doesNotThrow(()=>checkEntry(closed,totals,{kind:'refund',amountMinor:70000,reason:'Cancellation'}));
});

test('multi-receipt refund allocation preserves earlier manual receipts and exact minor units',()=>{
  const entries = [
    {_id:'receipt-a',kind:'advance',amountMinor:3000},
    {_id:'receipt-b',kind:'final',amountMinor:4000},
    {_id:'old-refund',kind:'refund',amountMinor:1500,allocations:[{receiptId:'receipt-a',amountMinor:1500}]}
  ];
  assert.deepEqual(allocateRefund(entries,2000),[
    {receiptId:'receipt-a',amountMinor:1500},{receiptId:'receipt-b',amountMinor:500}
  ]);
  assert.throws(()=>allocateRefund(entries,5501),/available receipt/);
});

test('legacy refunds consume eligible receipts before new ones can be allocated',()=>{
  const entries=[
    {_id:'receipt-a',kind:'advance',amountMinor:900},
    {_id:'refund-old',kind:'refund',amountMinor:800},
    {_id:'receipt-b',kind:'final',amountMinor:500}
  ];
  assert.deepEqual(allocateRefund(entries,350),[
    {receiptId:'receipt-a',amountMinor:100},{receiptId:'receipt-b',amountMinor:250}
  ]);
  assert.throws(()=>allocateRefund([
    entries[0],{kind:'refund',amountMinor:90,allocations:[{receiptId:'other-booking',amountMinor:90}]}
  ],100),/allocations need review/);
  assert.throws(()=>allocateRefund([
    entries[0],{kind:'refund',amountMinor:90,allocations:[{receiptId:'receipt-a',amountMinor:91}]}
  ],100),/allocations need review/);
});
