import {ApiError} from '../utils/http.js';
import {catalogRecord} from '../utils/catalog.js';
import {pktDate,atMinute,shiftDate} from '../utils/time.js';
import {summarize,chartSeries,operationalMetrics,csv} from '../utils/reporting.js';
const selectors='date status venueId venueName sportId sportName startMin endMin customer breakdown balanceDue refundDue';
const column=(label,value)=>({label,value:typeof value==='function'?value:row=>row[value]});
export function createReportService(models,{clock=()=>new Date()}={}){
  const {Booking,Payment,Expense}=models;
  const today=()=>pktDate(clock());
  function range(query){
    const to=query.to||today(),from=query.from||to.slice(0,7)+'-01';
    if(from>to||Date.parse(to)-Date.parse(from)>366*5*86400000)throw new ApiError(400,'INVALID_RANGE','Choose a valid report range of at most five years.');
    return {from,to,groupBy:query.groupBy};
  }
  async function data(from,to){
    const filter=from&&to?{date:{$gte:from,$lte:to}}:{};
    const [bookings,payments,expenses]=await Promise.all([
      Booking.find(filter).select(selectors).lean(),
      Payment.aggregate([{$match:filter},{$group:{_id:{bookingId:'$bookingId',date:'$date',type:'$type'},amount:{$sum:'$amount'}}},
        {$project:{_id:0,bookingId:'$_id.bookingId',date:'$_id.date',type:'$_id.type',amount:1}}]),
      Expense.aggregate([{$match:{...filter,isVoid:false}},{$group:{_id:'$date',amount:{$sum:'$amount'}}},{$project:{_id:0,date:'$_id',amount:1}}]),
    ]);
    const have=new Set(bookings.map(b=>String(b._id))),missing=[...new Set(payments.map(p=>String(p.bookingId)).filter(id=>!have.has(id)))];
    const extra=missing.length?await Booking.find({_id:{$in:missing}}).select(selectors).lean():[];
    return {bookings,payments,expenses,financialBookings:[...bookings,...extra]};
  }
  const overview=d=>summarize(d.bookings,d.payments,d.expenses,d.financialBookings);
  async function dashboard(){
    const date=today(),end=atMinute(shiftDate(date,1)),start=atMinute(date);
    const currentMonth=new Date(date.slice(0,7)+'-01T00:00:00Z');currentMonth.setUTCMonth(currentMonth.getUTCMonth()-11);
    const from=currentMonth.toISOString().slice(0,10);
    const [all,monthly,todays,upcoming]=await Promise.all([data(),data(from,date),
      Booking.find({startAt:{$lt:end},endAt:{$gt:start}}).sort({startAt:1}).lean(),
      Booking.find({status:{$in:['pending','confirmed']},startAt:{$gte:clock()}}).sort({startAt:1}).limit(20).lean()]);
    return {...overview(all),todaysBookings:todays.map(catalogRecord),todaysBookingCount:todays.length,upcomingEvents:upcoming.map(catalogRecord),
      charts:chartSeries(from,date,'month',monthly.bookings,monthly.payments,monthly.expenses)};
  }
  async function reports(query){
    const {from,to,groupBy}=range(query),d=await data(from,to);
    return {from,to,groupBy,...overview(d),...operationalMetrics(d.bookings,d.payments,d.financialBookings),
      charts:chartSeries(from,to,groupBy,d.bookings,d.payments,d.expenses)};
  }
  async function exportCsv(query){
    const {from,to}=range(query),filter={date:{$gte:from,$lte:to}};
    let columns,rows;
    if(query.type==='bookings'){
      rows=await Booking.find(filter).sort({date:1,startMin:1}).lean();
      columns=[column('Booking code','bookingCode'),column('Customer',r=>r.customer.name),column('Phone',r=>r.customer.phone),column('Venue','venueName'),
        column('Sport','sportName'),column('Date','date'),column('Start minutes','startMin'),column('End minutes','endMin'),column('Status','status'),
        column('Subtotal PKR',r=>r.breakdown.subtotal),column('Tax PKR',r=>r.breakdown.tax),column('Total PKR',r=>r.breakdown.total),
        column('Net paid PKR','netPaid'),column('Balance PKR','balanceDue'),column('Refund due PKR','refundDue')];
    }else if(['payments','refunds'].includes(query.type)){
      rows=await Payment.find(query.type==='refunds'?{...filter,type:'refund'}:filter).sort({date:1,createdAt:1}).lean();
      columns=[column('Booking','bookingCode'),column('Invoice','invoiceNumber'),column('Date','date'),column('Type','type'),column('Method','method'),
        column('Amount PKR','amount'),column('Reference','reference'),column('Reason','reason')];
    }else if(query.type==='expenses'){
      rows=await Expense.find({...filter,isVoid:false}).sort({date:1}).lean();
      columns=[column('Date','date'),column('Title','title'),column('Category','category'),column('Amount PKR','amount'),column('Note','note')];
    }else{
      const report=await reports(query);
      if(query.type==='venues'||query.type==='sports'){
        rows=query.type==='venues'?report.revenuePerVenue:report.revenuePerSport;columns=[column('Name','name'),column('Net revenue PKR','revenue')];
      }else if(query.type==='revenue'){
        rows=report.charts.revenue.map((row,i)=>({period:row.period,revenue:row.value,refunds:report.charts.refunds[i].value,
          expenses:report.charts.expenses[i].value,profit:report.charts.profit[i].value}));
        columns=[column('Period','period'),column('Revenue PKR','revenue'),column('Refunds PKR','refunds'),column('Expenses PKR','expenses'),column('Profit PKR','profit')];
      }else{
        rows=['totalBookings','advanceReceived','finalReceived','totalReceived','totalRefunds','pendingBalance','refundsDue','taxCollected','expenses','netProfit','cancellationRate','repeatCustomers']
          .map(metric=>({metric,value:report[metric]}));columns=[column('Metric','metric'),column('Value','value')];
      }
    }
    return csv(columns,rows);
  }
  return {dashboard,reports,exportCsv};
}
