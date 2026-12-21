import {once} from 'node:events';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';
import {makeAuthRouter} from '../src/auth/routes.js';
import {installPaymentRoutes} from '../src/payments/routes.js';

test('manual ledger routes expose only the signed-in workspace, validate pagination and keep payment metadata',async t=>{
  const bookingId='af'.repeat(12);
  const entryId='cd'.repeat(12);
  const recorded=[];
  const session=async token=>token==='owner'?{id:'owner',role:'owner',tenantId:'tenant-a'}:
    token==='admin'?{id:'admin',role:'super_admin'}:null;
  const service={
    read:async(actor,id,page)=>({tenant:actor.tenantId,id,page}),
    record:async(actor,id,input,key)=>{
      recorded.push({tenant:actor.tenantId,id,input,key});
      return {entries:[],totals:{},recordedEntry:{paidAt:input.paidAt},replay:false};
    },
    collections:async(actor,range)=>({tenant:actor.tenantId,range})
  };
  const app=createApp({authRouter:makeAuthRouter({session},{},(r,g)=>installPaymentRoutes(r,g,service))});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(r=>server.close(r)));
  const root='http://127.0.0.1:'+server.address().port+'/api/workspace';
  const base=root+'/bookings/'+bookingId+'/payments';
  const headers={cookie:'sports_admin_session=owner'};
  const get=(url,token)=>fetch(url,{headers:{cookie:'sports_admin_session='+token}});
  assert.equal((await get(base,'guest')).status,401);
  assert.equal((await get(base,'admin')).status,403);
  assert.equal((await get(base+'?tenantId=tenant-b','owner')).status,400);
  assert.equal((await get(base+'?limit=101','owner')).status,400);
  const read=await get(base+'?after='+entryId+'&limit=10','owner');
  assert.deepEqual(await read.json(),{tenant:'tenant-a',id:bookingId,page:{after:entryId,limit:10}});
  const paidAt='2026-12-20T12:00:00+05:00';
  const payment={kind:'advance',method:'cash',amountMinor:1900,paidAt};
  const key='1234567890abcdef';
  const record=await fetch(base,{method:'POST',headers:{...headers,'content-type':'application/json','idempotency-key':key},
    body:JSON.stringify(payment)});
  assert.equal(record.status,201);
  assert.equal((await record.json()).recordedEntry.paidAt,paidAt);
  assert.deepEqual(recorded,[{tenant:'tenant-a',id:bookingId,input:payment,key}]);
  const collection=await get(root+'/overview/collections?from=2026-12-20T00%3A00%3A00Z','owner');
  assert.deepEqual(await collection.json(),{tenant:'tenant-a',range:{from:'2026-12-20T00:00:00Z'}});
});
