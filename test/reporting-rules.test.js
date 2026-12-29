import {test,expect} from '@jest/globals';
import {summarize,groupKeys,csv,chartSeries} from '../src/utils/reporting.js';
const booking={_id:'1',status:'confirmed',date:'2026-12-29',balanceDue:200,refundDue:0,breakdown:{tax:200,total:2200}};
const payments=[{bookingId:'1',date:'2026-12-29',type:'advance',amount:1000},{bookingId:'1',date:'2026-12-29',type:'final',amount:1200},{bookingId:'1',date:'2026-12-29',type:'refund',amount:200}];
test('tax is informational; net profit never deducts sales tax',()=>{
  expect(summarize([booking],payments,[{date:'2026-12-29',amount:500}])).toMatchObject({totalReceived:2200,totalRefunds:200,netPaid:2000,taxCollected:182,expenses:500,netProfit:1500});
  expect(chartSeries('2026-12-28','2026-12-29','day',[booking],payments,[{date:'2026-12-29',amount:500}]).profit)
    .toEqual([{period:'2026-12-28',value:0},{period:'2026-12-29',value:1500}]);
});
test('week starts Monday, empty periods included, formula injection escaped',()=>{
  expect(groupKeys('2026-12-27','2026-12-29','week')).toEqual(['2026-12-21','2026-12-28']);
  expect(csv([{label:'Name',value:r=>r.name}],[{name:'=HYPERLINK("x")'}])).toContain("'=HYPERLINK");
});
