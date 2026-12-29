import {z} from 'zod';
import {phone} from './booking.js';
import {listBase} from './operations.js';
export const messageCreate=z.object({name:z.string().trim().min(1).max(120),phone,
  email:z.string().trim().email().max(254).optional(),subject:z.string().trim().min(1).max(200),message:z.string().trim().min(1).max(4000)}).strict();
export const feedbackCreate=z.object({name:z.string().trim().max(120).optional().transform(v=>v||'Sports Guest'),
  rating:z.number().int().min(1).max(5),comment:z.string().trim().min(1).max(4000)}).strict();
const base=listBase.extend({sort:z.enum(['createdAt','-createdAt','name','-name']).default('-createdAt')});
export const messageList=base.extend({status:z.enum(['read','unread']).optional()}).strict();
const feedbackStatus=z.enum(['approved','rejected','pending']);
export const feedbackList=base.extend({status:feedbackStatus.optional()}).strict();
export const publicFeedbackList=base.strict();
export const messageUpdate=z.object({status:z.enum(['read','unread'])}).strict();
export const feedbackUpdate=z.object({status:feedbackStatus}).strict();
