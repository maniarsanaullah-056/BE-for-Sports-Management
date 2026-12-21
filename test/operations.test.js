import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { once } from 'node:events';
import { allowedTransition } from '../src/booking/rules.js';
import { calendarRange, createOperationsService, expirePendingHold, installOperationsRoutes } from '../src/booking/operations.js';

const ids={a:'000000000000000000000001', b:'000000000000000000000002', court:'000000000000000000000003'};

test('calendar validates a bounded range and no-show requires the end of a confirmed booking', () => {
  const end = new Date('2030-05-02T18:00:00Z');
  assert.equal(+calendarRange('2030-05-01T00:00:00Z','2030-05-08T00:00:00Z').start, +new Date('2030-05-01'));
  assert.throws(() => calendarRange('2030-05-01','2030-05-10'), /range/);
  assert.equal(allowedTransition('confirmed','no_show',{endUtc:end},new Date(+end-1)),false);
  assert.equal(allowedTransition('confirmed','no_show',{endUtc:end},end),true);
  for(const s of ['pending','completed','cancelled']) assert.equal(allowedTransition(s,'no_show',{endUtc:end,expiresAt:new Date(+end+1)},end),false);
});

test('hold expiry releases exactly that tenant’s claims only after a matching pending transition', async () => {
  const calls=[];
  const session={};
  const now=new Date('2030-05-01');
  let modifiedCount=0;
  const b={updateOne:async (...a)=>{calls.push(a);return {modifiedCount};}};
  const c={deleteMany:async (...a)=>calls.push(a)};
  await expirePendingHold(b,c,ids.a,ids.court,now,session);
  assert.equal(calls.length,1);
  modifiedCount=1;
  await expirePendingHold(b,c,ids.a,ids.court,now,session);
  assert.deepEqual(calls[1][0],{_id:ids.court,tenantId:ids.a,status:'pending',expiresAt:{$lte:now}});
  assert.deepEqual(calls[2],[{tenantId:ids.a,bookingId:ids.court},{session}]);
});

test('calendar and customer reads are scoped and search treats punctuation literally', async () => {
  const seen=[];
  const query=filter=>{seen.push(filter);return {
    select(){return this;}, sort(){return this;}, limit(){return this;}, async lean(){return [];}
  };};
  const q={find:query};
  const service=createOperationsService(null,{Booking:q,Customer:q,TimeBlock:q},{});
  await service.calendar(ids.a,{from:'2030-05-01',until:'2030-05-02',spaceId:ids.court});
  await service.customers(ids.b,{q:'(.*)',limit:10});
  assert.deepEqual(seen.map(f=>f.tenantId),[ids.a,ids.a,ids.b]);
  assert.equal(seen[0].spaceId,ids.court);
  assert.equal(seen[2].$or[0].name.$regex,'\\(\\.\\*\\)');
});

test('operations HTTP routes derive tenant from owner session and validate requests', async () => {
  const app=express();
  app.use(express.json());
  const router=express.Router();
  const seen=[];
  const need=(req,res,next)=>{const value=req.get('x-test-user');if(!value)return res.sendStatus(401);req.actor={role:value==='admin'?'super_admin':'owner',tenantId:value==='a'?ids.a:ids.b};next();};
  const role=x=>(req,res,next)=>req.actor.role===x?next():res.sendStatus(403);
  installOperationsRoutes(router,{need,role},{
    async calendar(tenantId,input){seen.push({tenantId,input});return {bookings:[],closures:[]};},
    async cancelClosure(actor,id){seen.push({tenantId:actor.tenantId,id});}
  });
  app.use('/api',router);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api';
  const url='/workspace/calendar?from=2030-05-01T00:00:00Z&until=2030-05-02T00:00:00Z';
  try {
    assert.equal((await fetch(base+url)).status,401);
    assert.equal((await fetch(base+url,{headers:{'x-test-user':'admin'}})).status,403);
    assert.equal((await fetch(base+url+'&tenantId='+ids.b,{headers:{'x-test-user':'a'}})).status,400);
    assert.equal((await fetch(base+url,{headers:{'x-test-user':'a'}})).status,200);
    assert.equal((await fetch(base+'/workspace/closures/'+ids.court,{method:'DELETE',headers:{'x-test-user':'b'}})).status,204);
    assert.deepEqual(seen.map(x=>x.tenantId),[ids.a,ids.b]);
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
});
