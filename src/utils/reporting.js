import {shiftDate} from './time.js';
import {taxPortion} from './money.js';
export const statuses=['pending','confirmed','completed','cancelled'];
export const zeroCounts=()=>Object.fromEntries(statuses.map(s=>[s,0]));
export const sum=(rows,key)=>rows.reduce((n,row)=>n+(row[key]||0),0);
export function groupKey(date,groupBy){
  if(groupBy==='month')return date.slice(0,7);
  if(groupBy==='week'){const day=new Date(date+'T00:00:00Z').getUTCDay();return shiftDate(date,-((day+6)%7));}
  return date;
}
export function groupKeys(from,to,groupBy){
  const values=new Set();
  for(let date=from;date<=to;date=shiftDate(date,1)){values.add(groupKey(date,groupBy));if(date===to)break;}
  return [...values];
}
export function summarize(bookings,payments,expenses,financialBookings=bookings){
  const counts=zeroCounts();for(const b of bookings)counts[b.status]++;
  const advanceReceived=sum(payments.filter(p=>p.type==='advance'),'amount');
  const finalReceived=sum(payments.filter(p=>p.type==='final'),'amount');
  const totalRefunds=sum(payments.filter(p=>p.type==='refund'),'amount');
  const totalReceived=advanceReceived+finalReceived,netPaid=totalReceived-totalRefunds;
  const expenseTotal=sum(expenses,'amount');
  const breakdown=new Map(financialBookings.map(b=>[String(b._id),b.breakdown]));
  const paid=new Map();
  for(const p of payments){const key=String(p.bookingId);paid.set(key,(paid.get(key)||0)+(p.type==='refund'?-p.amount:p.amount));}
  const taxCollected=Math.round([...paid].reduce((total,[id,amount])=>{
    const price=breakdown.get(id);return total+(price?taxPortion(amount,price.tax,price.total):0);
  },0));
  return {counts,totalBookings:bookings.length,advanceReceived,finalReceived,totalReceived,totalRefunds,netPaid,
    pendingBalance:sum(bookings,'balanceDue'),refundsDue:sum(bookings,'refundDue'),taxCollected,
    expenses:expenseTotal,netProfit:netPaid-expenseTotal};
}
export function chartSeries(from,to,groupBy,bookings,payments,expenses){
  const buckets=new Map(groupKeys(from,to,groupBy).map(key=>[key,{period:key,...zeroCounts(),revenue:0,refunds:0,expenses:0}]));
  for(const b of bookings){const row=buckets.get(groupKey(b.date,groupBy));if(row)row[b.status]++;}
  for(const p of payments){const row=buckets.get(groupKey(p.date,groupBy));if(row)row[p.type==='refund'?'refunds':'revenue']+=p.amount;}
  for(const e of expenses){const row=buckets.get(groupKey(e.date,groupBy));if(row)row.expenses+=e.amount;}
  const values=[...buckets.values()];
  return {bookingsByStatus:values.map(({period,pending,confirmed,completed,cancelled})=>({period,pending,confirmed,completed,cancelled})),
    revenue:values.map(({period,revenue})=>({period,value:revenue})),refunds:values.map(({period,refunds})=>({period,value:refunds})),
    expenses:values.map(({period,expenses})=>({period,value:expenses})),
    profit:values.map(({period,revenue,refunds,expenses})=>({period,value:revenue-refunds-expenses}))};
}
export function operationalMetrics(bookings,payments,financialBookings){
  const bookingById=new Map(financialBookings.map(b=>[String(b._id),b]));
  const venueMap=new Map(),sportMap=new Map();
  for(const p of payments){
    const booking=bookingById.get(String(p.bookingId));if(!booking)continue;
    const amount=p.type==='refund'?-p.amount:p.amount;
    for(const [map,id,name] of [[venueMap,String(booking.venueId),booking.venueName],[sportMap,String(booking.sportId),booking.sportName]]){
      const row=map.get(id)||{id,name,revenue:0};row.revenue+=amount;map.set(id,row);
    }
  }
  const peak=new Map(Array.from({length:24},(_,hour)=>[hour,{hour,bookings:0,slotCount:0}]));
  const customers=new Map();
  for(const b of bookings.filter(b=>b.status!=='cancelled')){
    const hours=new Set();
    for(let min=b.startMin;min<b.endMin;min+=30){const hour=Math.floor(min/60)%24;hours.add(hour);peak.get(hour).slotCount++;}
    for(const hour of hours)peak.get(hour).bookings++;
    const phone=b.customer.phone;customers.set(phone,(customers.get(phone)||0)+1);
  }
  const repeatCustomers=[...customers.values()].filter(n=>n>1).length;
  return {revenuePerVenue:[...venueMap.values()].sort((a,b)=>b.revenue-a.revenue),revenuePerSport:[...sportMap.values()].sort((a,b)=>b.revenue-a.revenue),
    peakHours:[...peak.values()],cancellationRate:bookings.length?Math.round(bookings.filter(b=>b.status==='cancelled').length/bookings.length*10000)/100:0,
    totalCustomers:customers.size,repeatCustomers,repeatCustomerRate:customers.size?Math.round(repeatCustomers/customers.size*10000)/100:0};
}
export function csv(columns,rows){
  const cell=value=>{
    let v=String(value??'');
    if(typeof value==='string'&&/^[\t\r\n ]*[=+\-@]/.test(v))v="'"+v;
    return '"'+v.replaceAll('"','""')+'"';
  };
  return [columns.map(c=>cell(c.label)).join(','),...rows.map(row=>columns.map(c=>cell(c.value(row))).join(','))].join('\r\n')+'\r\n';
}
