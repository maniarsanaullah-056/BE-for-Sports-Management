import {ApiError} from '../utils/http.js';
import {catalogRecord,literalSearch,listSort} from '../utils/catalog.js';
import {paymentState} from '../utils/money.js';
import {pktDate} from '../utils/time.js';
import {ensureCounter,nextCode} from './bookings.js';
const notFound=label=>new ApiError(404,'NOT_FOUND',label+' not found.');
const conflict=(code,message)=>new ApiError(409,code,message);
function dateRange(query,field,filter){if(query.from||query.to)filter[field]={...(query.from?{$gte:query.from}:{}),...(query.to?{$lte:query.to}:{})};}
function search(query,fields,filter){if(query.search){const re=literalSearch(query.search);filter.$or=fields.map(key=>({[key]:re}));}}
async function page(model,filter,query,mapper=catalogRecord){
  const [rows,total]=await Promise.all([model.find(filter).sort(listSort(query.sort)).skip((query.page-1)*query.limit).limit(query.limit).lean(),model.countDocuments(filter)]);
  return {data:rows.map(mapper),meta:{page:query.page,limit:query.limit,total}};
}
export function createFinanceService(db,models,{clock=()=>new Date()}={}){
  const {Booking,Invoice,Payment,Expense,Venue,Counter,AuditLog}=models;
  const today=()=>pktDate(clock());
  async function audit(adminId,action,entity,entityId,session){await AuditLog.create([{adminId,action,entity,entityId}],{session});}
  function invoiceView(invoice,booking){
    return {...catalogRecord(invoice),status:booking.status,paymentStatus:booking.paymentStatus,
      received:booking.received,refunded:booking.refunded,netPaid:booking.netPaid,balanceDue:booking.balanceDue,refundDue:booking.refundDue,
      cancellationFee:booking.cancellationFee};
  }
  async function invoices(query){
    const filter={};dateRange(query,'issuedOn',filter);search(query,['invoiceNumber','bookingCode','customer.name','customer.phone','venueName','sportName'],filter);
    if(query.paymentStatus)filter.bookingId={$in:await Booking.distinct('_id',{paymentStatus:query.paymentStatus})};
    const r=await page(Invoice,filter,{...query,sort:query.sort.includes('date')||query.sort.includes('startAt')?(query.sort.startsWith('-')?'-issuedOn':'issuedOn'):query.sort});
    const bookings=await Booking.find({_id:{$in:r.data.map(x=>x.bookingId)}}).lean();
    return {...r,data:r.data.map(invoice=>{
      const booking=bookings.find(b=>String(b._id)===String(invoice.bookingId));
      if(!booking)throw notFound('Booking');
      return invoiceView({_id:invoice.id,...invoice},booking);
    })};
  }
  async function invoiceDetail(id){
    const invoice=await Invoice.findById(id).lean();if(!invoice)throw notFound('Invoice');
    const booking=await Booking.findById(invoice.bookingId).lean();if(!booking)throw notFound('Booking');
    return invoiceView(invoice,booking);
  }
  async function eligible(query){
    const filter={status:{$ne:'cancelled'},_id:{$nin:await Invoice.distinct('bookingId')}};
    if(query.paymentStatus)filter.paymentStatus=query.paymentStatus;
    search(query,['bookingCode','customer.name','customer.phone','venueName','sportName'],filter);
    return page(Booking,filter,query,b=>({...catalogRecord(b),isFullyPaid:b.balanceDue===0&&b.refundDue===0}));
  }
  async function createInvoice({bookingId},adminId){
    const counter='invoice:'+today().slice(0,4);await ensureCounter(Counter,counter);
    let result;
    try{await db.transaction(async session=>{
      const booking=await Booking.findByIdAndUpdate(bookingId,{$inc:{allocationVersion:1}},{new:true,session});
      if(!booking)throw notFound('Booking');
      if(booking.status==='cancelled')throw conflict('BOOKING_CANCELLED','Cancelled bookings cannot be invoiced.');
      if(await Invoice.exists({bookingId}).session(session))throw conflict('INVOICE_EXISTS','This booking already has an invoice.');
      const invoiceNumber=await nextCode(Counter,counter,'INV',4,session);
      const [invoice]=await Invoice.create([{invoiceNumber,bookingId,bookingCode:booking.bookingCode,customer:booking.customer,
        venueName:booking.venueName,sportName:booking.sportName,date:booking.date,startMin:booking.startMin,endMin:booking.endMin,
        equipment:booking.equipment,hourlyRate:booking.hourlyRate,breakdown:booking.breakdown,issuedOn:today()}],{session});
      await audit(adminId,'invoice.create','Invoice',invoice._id,session);result=invoiceView(invoice,booking);
    });}catch(e){if(e.code===11000)throw conflict('INVOICE_EXISTS','This booking already has an invoice.');throw e;}
    return result;
  }
  async function paymentList(query){
    const filter={};for(const key of ['bookingId','type','method'])if(query[key])filter[key]=query[key];
    if(query.invoiceNumber){
      const invoice=await Invoice.findOne({invoiceNumber:query.invoiceNumber}).select('bookingId').lean();
      if(!invoice||(filter.bookingId&&String(invoice.bookingId)!==filter.bookingId))return {data:[],meta:{page:query.page,limit:query.limit,total:0}};
      filter.bookingId=invoice.bookingId;
    }
    dateRange(query,'date',filter);search(query,['bookingCode','invoiceNumber','reference','reason'],filter);
    return page(Payment,filter,query);
  }
  async function record(input,adminId,refund=false){
    let result;
    await db.transaction(async session=>{
      const invoice=input.invoiceNumber?await Invoice.findOne({invoiceNumber:input.invoiceNumber}).session(session):null;
      if(input.invoiceNumber&&!invoice)throw notFound('Invoice');
      const booking=await Booking.findById(invoice?.bookingId||input.bookingId).session(session);
      if(!booking)throw notFound('Booking');
      let type;
      if(refund){
        if(input.amount>booking.netPaid)throw conflict('REFUND_EXCEEDS_PAID','Refund cannot exceed the net paid amount.');
        booking.refunded+=input.amount;type='refund';
      }else{
        if(booking.status==='cancelled')throw conflict('BOOKING_CANCELLED','Cancelled bookings cannot receive payments.');
        if(input.date>today())throw new ApiError(400,'INVALID_DATE','Payment date cannot be in the future.');
        if(input.amount>booking.balanceDue&&!input.allowOverpayment)throw conflict('OVERPAYMENT','Payment exceeds the outstanding balance.');
        const first=!await Payment.exists({bookingId:booking._id,type:{$in:['advance','final']}}).session(session);
        type=first&&input.amount<booking.balanceDue?'advance':'final';
        booking.received+=input.amount;
      }
      if(!Number.isSafeInteger(booking.received)||!Number.isSafeInteger(booking.refunded))throw new ApiError(400,'INVALID_AMOUNT','Amount is too large.');
      Object.assign(booking,paymentState(booking.breakdown.total,booking.status,booking.received,booking.refunded,booking.cancellationFee));
      await booking.save({session});
      const invoiceRow=invoice||await Invoice.findOne({bookingId:booking._id}).session(session);
      const [payment]=await Payment.create([{bookingId:booking._id,bookingCode:booking.bookingCode,invoiceNumber:invoiceRow?.invoiceNumber||'',
        amount:input.amount,method:input.method,date:refund?today():input.date,reference:input.reference||'',reason:input.reason||'',type,adminId}],{session});
      await audit(adminId,refund?'payment.refund':'payment.create','Payment',payment._id,session);
      result={...catalogRecord(payment),booking:catalogRecord(booking)};
    });
    return result;
  }
  async function expenses(query){
    const filter={};if(!query.includeVoid)filter.isVoid=false;if(query.venueId)filter.venueId=query.venueId;
    dateRange(query,'date',filter);search(query,['title','category','note'],filter);return page(Expense,filter,query);
  }
  async function expenseMutate(id,input,adminId,action){
    let result;
    await db.transaction(async session=>{
      const existing=id?await Expense.findById(id).session(session):null;
      if(id&&!existing)throw notFound('Expense');
      if(existing?.isVoid)throw conflict('EXPENSE_VOID','Voided expenses cannot be edited.');
      if(input.venueId&&!await Venue.exists({_id:input.venueId}).session(session))throw new ApiError(400,'INVALID_REFERENCE','Venue does not exist.');
      if(input.date&&input.date>today())throw new ApiError(400,'INVALID_DATE','Expense date cannot be in the future.');
      const doc=existing||new Expense(input);
      if(action==='delete')doc.isVoid=true;else if(existing)doc.set(input);
      await doc.save({session});await audit(adminId,'expense.'+action,'Expense',doc._id,session);result=catalogRecord(doc);
    });return result;
  }
  async function customers(query){
    const dir=query.sort.startsWith('-')?-1:1, field=query.sort.replace(/^-/,'');
    const pipeline=[{$sort:{createdAt:-1,_id:-1}},{$group:{_id:'$customer.phone',name:{$first:'$customer.name'},email:{$first:'$customer.email'},
      createdAt:{$first:'$createdAt'},totalBookings:{$sum:1},balanceDue:{$sum:'$balanceDue'},netPaid:{$sum:'$netPaid'},refundDue:{$sum:'$refundDue'}}}];
    if(query.search){const re=literalSearch(query.search);pipeline.push({$match:{$or:[{name:re},{_id:re}]}});}
    pipeline.push({$facet:{rows:[{$sort:{[field]:dir,_id:dir}},{$skip:(query.page-1)*query.limit},{$limit:query.limit}],total:[{$count:'count'}]}});
    const [r]=await Booking.aggregate(pipeline);
    const rows=r.rows, bookings=await Booking.find({'customer.phone':{$in:rows.map(x=>x._id)}}).sort({startAt:-1}).lean();
    return {data:rows.map(({_id,...c})=>({...c,phone:_id,bookings:bookings.filter(b=>b.customer.phone===_id).map(catalogRecord)})),
      meta:{page:query.page,limit:query.limit,total:r.total[0]?.count||0}};
  }
  return {invoices,invoiceDetail,eligible,createInvoice,paymentList,record,expenses,expenseMutate,customers};
}
