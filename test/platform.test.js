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
