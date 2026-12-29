import { ApiError } from './http.js';
export const SLOT_MS = 30 * 60000;
const PKT_OFFSET = 5 * 3600000;
export function pktDate(instant = new Date()) {
  return new Date(Number(instant) + PKT_OFFSET).toISOString().slice(0,10);
}
export function dateValid(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const utc=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(utc) && new Date(utc).toISOString().slice(0,10)===value;
}
export function atMinute(date, minute = 0) {
  if(!dateValid(date)) throw new ApiError(400,'INVALID_DATE','Use a valid YYYY-MM-DD date.');
  return new Date(Date.parse(date+'T00:00:00Z')-PKT_OFFSET+minute*60000);
}
export function weekday(date) {
  return ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(Date.parse(date+'T00:00:00Z')).getUTCDay()];
}
export function shiftDate(date, days) {
  return new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
}
export function slots(start, end) {
  const result=[];
  for(let time=Number(start);time<Number(end);time+=SLOT_MS)result.push(new Date(time));
  return result;
}
export function mergeBusy(times, origin) {
  const result=[];
  for(const time of times.sort((a,b)=>Number(a)-Number(b))) {
    const startMin=(Number(time)-Number(origin))/60000, endMin=startMin+30;
    const last=result.at(-1);
    if(last && last.endMin===startMin)last.endMin=endMin;
    else result.push({startMin,endMin});
  }
  return result;
}
