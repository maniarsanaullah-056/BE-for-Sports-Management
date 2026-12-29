import {ok} from '../utils/http.js';
export function financeController(service){
  const list=method=>async(req,res)=>{const r=await service[method](req.validQuery);return ok(res,r.data,200,r.meta);};
  return {invoices:list('invoices'),eligible:list('eligible'),paymentList:list('paymentList'),expenses:list('expenses'),customers:list('customers'),
    invoiceDetail:async(req,res)=>ok(res,await service.invoiceDetail(req.validParams.id)),
    createInvoice:async(req,res)=>ok(res,await service.createInvoice(req.input,req.admin._id),201),
    payment:async(req,res)=>ok(res,await service.record(req.input,req.admin._id),201),
    refund:async(req,res)=>ok(res,await service.record(req.input,req.admin._id,true),201),
    createExpense:async(req,res)=>ok(res,await service.expenseMutate(null,req.input,req.admin._id,'create'),201),
    updateExpense:async(req,res)=>ok(res,await service.expenseMutate(req.validParams.id,req.input,req.admin._id,'update')),
    voidExpense:async(req,res)=>ok(res,await service.expenseMutate(req.validParams.id,{},req.admin._id,'delete'))};
}
