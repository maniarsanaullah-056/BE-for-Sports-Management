import {z} from 'zod';
import {objectId} from './catalog.js';
import {dateString} from './booking.js';
import {listBase,rangeCheck,paymentStatus} from './operations.js';
const method=z.enum(['cash','bank_transfer','jazzcash','easypaisa']);
const amount=z.number().int().min(1).max(1000000000);
const invoiceNumber=z.string().trim().toUpperCase().regex(/^INV-\d{4}-\d{4,}$/);
export const invoiceCreate=z.object({bookingId:objectId}).strict();
export const paymentCreate=z.object({invoiceNumber:invoiceNumber.optional(),bookingId:objectId.optional(),amount,method,
  reference:z.string().trim().max(100).optional(),date:dateString,allowOverpayment:z.boolean().default(false)}).strict()
  .refine(v=>Boolean(v.invoiceNumber)!==Boolean(v.bookingId),'Provide exactly one of bookingId or invoiceNumber.');
export const refundCreate=z.object({bookingId:objectId,amount,method,reason:z.string().trim().min(1).max(1000)}).strict();
const range={from:dateString.optional(),to:dateString.optional()};
export const invoiceList=listBase.extend({...range,paymentStatus:paymentStatus.optional()}).strict().superRefine(rangeCheck);
export const eligibleList=listBase.extend({paymentStatus:paymentStatus.optional()}).strict();
export const paymentList=listBase.extend({...range,bookingId:objectId.optional(),invoiceNumber:invoiceNumber.optional(),
  type:z.enum(['advance','final','refund']).optional(),method:method.optional()}).strict().superRefine(rangeCheck);
const expense=z.object({title:z.string().trim().min(1).max(120),category:z.string().trim().min(1).max(80),amount,date:dateString,
  venueId:objectId.nullable().optional(),note:z.string().trim().max(2000).optional()}).strict();
export const expenseCreate=expense;
export const expenseUpdate=expense.partial().refine(v=>Object.keys(v).length>0,'Provide at least one field.');
export const expenseList=listBase.extend({...range,venueId:objectId.optional(),includeVoid:z.enum(['true','false']).transform(v=>v==='true').optional()}).strict().superRefine(rangeCheck);
export const customerList=listBase.extend({sort:z.enum(['name','-name','createdAt','-createdAt']).default('-createdAt')}).strict();
