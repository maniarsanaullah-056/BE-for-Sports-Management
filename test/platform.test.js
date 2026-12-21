import {once} from 'node:events';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';
import {makeAuthRouter} from '../src/auth/routes.js';
import {installOverviewRoutes} from '../src/platform/overview.js';

test('platform metrics are absent for guests and tenant owners',async t=>{
  let reads=0;
  const store={session:async token=>token==='owner'?{role:'owner',tenantId:'alpha'}:token==='admin'?{role:'super_admin',id:'admin'}:null};
  const app=createApp({authRouter:makeAuthRouter(store,{},(router,guards)=>installOverviewRoutes(router,guards,async actor=>{
    assert.equal(actor.id,'admin');reads++;return {totals:{businessCount:2},businesses:[]};
  }))});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(r=>server.close(r)));
  const url='http://127.0.0.1:'+server.address().port+'/api/platform/overview';
  const hit=token=>fetch(url,{headers:{cookie:'sports_admin_session='+token}});
  assert.equal((await hit('guest')).status,401);
  assert.equal((await hit('owner')).status,403);
  assert.deepEqual((await (await hit('admin')).json()).totals,{businessCount:2});
  assert.equal(reads,1);
});

test('business details and status changes require Super Admin and validate inputs',async t=>{
  const id='ab'.repeat(12);
  const changes=[];
  const caller=async token=>token==='admin'?{id:'admin',role:'super_admin'}:token==='owner'?{id:'owner',role:'owner',tenantId:'tenant-a'}:null;
  const service=Object.assign(async()=>({}),{
    inspect:async(actor,found)=>({business:{id:found},viewer:actor.id}),
    setStatus:async(actor,found,status)=>{
      changes.push({actor:actor.id,id:found,status});
      return {id:found,status};
    },
  });
  const app=createApp({authRouter:makeAuthRouter({session:caller},{},(r,g)=>installOverviewRoutes(r,g,service))});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(r=>server.close(r)));
  const url='http://127.0.0.1:'+server.address().port+'/api/platform/businesses/';
  const change=(who,body)=>fetch(url+id+'/status',{method:'PUT',headers:{'content-type':'application/json',cookie:'sports_admin_session='+who},
    body:JSON.stringify(body)});
  assert.equal((await change('owner',{status:'suspended'})).status,403);
  assert.equal((await change('admin',{status:'unknown'})).status,400);
  assert.equal((await change('admin',{status:'active',tenantId:'tenant-b'})).status,400);
  const details=await fetch(url+id,{headers:{cookie:'sports_admin_session=admin'}});
  assert.equal(details.status,200);
  assert.deepEqual(await details.json(),{business:{id},viewer:'admin'});
  const status=await change('admin',{status:'suspended'});
  assert.equal(status.status,200);
  assert.deepEqual(await status.json(),{business:{id,status:'suspended'}});
  assert.deepEqual(changes,[{actor:'admin',id,status:'suspended'}]);
});
