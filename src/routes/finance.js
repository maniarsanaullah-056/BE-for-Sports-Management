import {Router} from 'express';
import {financeController} from '../controllers/finance.js';
import {validateBody,validateParams,validateQuery} from '../middlewares/validate.js';
import {idParams} from '../validators/catalog.js';
import {invoiceCreate,paymentCreate,refundCreate,invoiceList,eligibleList,paymentList,expenseCreate,expenseUpdate,expenseList,customerList} from '../validators/finance.js';
export function financeRouter(service){
  const router=Router(),c=financeController(service);
  router.get('/invoices',validateQuery(invoiceList),c.invoices);
  router.get('/invoices/eligible',validateQuery(eligibleList),c.eligible);
  router.post('/invoices',validateBody(invoiceCreate),c.createInvoice);
  router.get('/invoices/:id',validateParams(idParams),c.invoiceDetail);
  router.get('/payments',validateQuery(paymentList),c.paymentList);
  router.post('/payments',validateBody(paymentCreate),c.payment);
  router.post('/refunds',validateBody(refundCreate),c.refund);
  router.get('/expenses',validateQuery(expenseList),c.expenses);
  router.post('/expenses',validateBody(expenseCreate),c.createExpense);
  router.patch('/expenses/:id',validateParams(idParams),validateBody(expenseUpdate),c.updateExpense);
  router.delete('/expenses/:id',validateParams(idParams),c.voidExpense);
  router.get('/customers',validateQuery(customerList),c.customers);
  return router;
}
