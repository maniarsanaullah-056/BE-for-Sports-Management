export const HOUR=3_600_000;
const dayCode = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export class BookingError extends Error {
  constructor(status, message) { super(message); this.status=status; }
}
const fCache = new Map();
export function local(date, zone) {
  let f=fCache.get(zone);
  if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});fCache.set(zone,f);}
  const a=Object.fromEntries(f.formatToParts(date).map(p=>[p.type,p.value]));
  return {date:a.year+'-'+a.month+'-'+a.day,day:dayCode.indexOf(a.weekday),hour:Number(a.hour),minute:Number(a.minute),second:Number(a.second)};
}
export function slotStarts(start,hours) {
  if (!(start instanceof Date) || !Number.isFinite(+start) || !Number.isInteger(hours) || hours<1||hours>12) throw new BookingError(400,'Invalid booking hours.');
  return Array.from({length:hours},(_,i)=>new Date(+start+i*HOUR));
}
export function openFor(space, zone, start,hours,now=new Date()) {
  const blocks=slotStarts(start,hours);
  return +start>=+now && +start<+now+120*24*HOUR && blocks.every(d=>{
    const v=local(d,zone);
    return v.minute===0&&v.second===0&&d.getMilliseconds()===0&&space.hours.some(x=>x.day===v.day&&v.hour>=x.start&&v.hour<x.end);
  });
}
export function normalizePhone(value) {
  const cleaned=value.trim().replace(/[\s()-]/g,'');
  if(!/^\+?\d{7,15}$/.test(cleaned))throw new BookingError(400,'Enter a valid phone number.');
  if(/^03\d{9}$/.test(cleaned))return '+92'+cleaned.slice(1);
  if(/^923\d{9}$/.test(cleaned))return '+'+cleaned;
  if(/^00923\d{9}$/.test(cleaned))return '+'+cleaned.slice(2);
  return cleaned;
}
export function allowedTransition(status,next,booking,now){
  if(status==='pending')return ['confirmed','declined','cancelled'].includes(next)&&+booking.expiresAt>+now;
  if(status==='confirmed')return next==='cancelled'||(['completed','no_show'].includes(next)&&+now>=+booking.endUtc);
  return false;
}
