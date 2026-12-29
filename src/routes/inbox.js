import {Router} from 'express';
import {inboxController} from '../controllers/inbox.js';
import {validateBody,validateQuery,validateParams} from '../middlewares/validate.js';
import {idParams} from '../validators/catalog.js';
import {messageCreate,feedbackCreate,messageList,feedbackList,publicFeedbackList,messageUpdate,feedbackUpdate} from '../validators/inbox.js';
import {publicLimit} from './bookings.js';
export function publicInboxRouter(service){
  const r=Router(),c=inboxController(service);
  r.post('/messages',publicLimit(10),validateBody(messageCreate),c.message);
  r.post('/feedback',publicLimit(10),validateBody(feedbackCreate),c.feedback);
  r.get('/feedback',validateQuery(publicFeedbackList),c.publicFeedback);
  return r;
}
export function adminInboxRouter(service){
  const r=Router(),c=inboxController(service);
  r.get('/messages',validateQuery(messageList),c.messages);
  r.patch('/messages/:id',validateParams(idParams),validateBody(messageUpdate),c.update('messages'));
  r.get('/feedback',validateQuery(feedbackList),c.adminFeedback);
  r.patch('/feedback/:id',validateParams(idParams),validateBody(feedbackUpdate),c.update('feedback'));
  return r;
}
