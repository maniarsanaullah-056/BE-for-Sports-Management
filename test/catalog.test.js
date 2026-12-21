import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { makeAuthRouter } from '../src/auth/routes.js';
import { installCatalogRoutes } from '../src/catalog/routes.js';

test('venue CRUD is scoped to the authenticated owner; guest catalog is slug scoped',async t=>{
  const id='6498690fb283a690057cd111';
  const item={_id:id,name:'Demo Indoor',address:'Demo street',timezone:'Asia/Karachi',parking:{status:'limited'},tenantId:'A'};
  let archived=false;
  const service={
    session:async token=>token==='a'?{role:'owner',tenantId:'A'}:token==='b'?{role:'owner',tenantId:'B'}:null
  };
  const catalog={
    listVenues:async tenant=>tenant==='A'?[{_id:id,name:item.name}]:[],
    createVenue:async (tenant,v)=>({...v,_id:id,tenantId:tenant}),
    updateVenue:async (tenant,key,v)=>tenant==='A'&&key===id?({...item,...v}):null,
    archiveVenue:async (tenant,key)=>{if(tenant!=='A'||key!==id)return null;archived=true;return item;},
    publicVenues:async slug=>slug==='alpha'?{business:{slug},venues:archived?[]:[{name:item.name}]}:null
  };
  const router=makeAuthRouter(service,{},(r,guards)=>installCatalogRoutes(r,guards,catalog));
  const server=createApp({authRouter:router}).listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(r=>server.close(r)));
  const origin='http://127.0.0.1:'+server.address().port+'/api';
  const request=(path,method='GET',token,body)=>fetch(origin+path,{method,headers:{...(token?{cookie:'sports_admin_session='+token}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const path='/workspace/venues';
  assert.equal((await request(path)).status,401);
  assert.deepEqual(await (await request(path+'?tenantId=A','GET','b')).json(),{venues:[]});
  const v={name:item.name,address:item.address,timezone:item.timezone,parking:item.parking};
  assert.equal((await request(path,'POST','a',{...v,tenantId:'B'})).status,400);
  const made=await request(path,'POST','a',v);
  assert.equal(made.status,201);
  assert.equal((await made.json()).venue.tenantId,undefined);
  assert.equal((await request(path+'/'+id,'PUT','b',v)).status,404);
  assert.equal((await request(path+'/'+id,'PUT','a',v)).status,200);
  assert.equal((await request('/public/alpha/venues')).status,200);
  assert.equal((await request('/public/missing/venues')).status,404);
  assert.equal((await request(path+'/'+id,'DELETE','b')).status,404);
  assert.equal((await request(path+'/'+id,'DELETE','a')).status,204);
  assert.deepEqual((await (await request('/public/alpha/venues')).json()).venues,[]);
});

test('space rules reject overlapping hours and inverted player limits',async t=>{
  const service={session:async()=>({role:'owner',tenantId:'A'})};
  let calls=0;
  const catalog={createSpace:async()=>{calls++;return {_id:'space'}}};
  const server=createApp({authRouter:makeAuthRouter(service,{},(r,g)=>installCatalogRoutes(r,g,catalog))}).listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
  const url='http://127.0.0.1:'+server.address().port+'/api/workspace/venues/6498690fb283a690057cd111/spaces';
  const send=body=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const data={name:'Court 1',type:'indoor',sports:['Football'],minPlayers:4,maxPlayers:10,hourlyRateMinor:200000,currency:'PKR',hours:[{day:0,start:7,end:9}]};
  assert.equal((await send({...data,minPlayers:11})).status,400);
  assert.equal((await send({...data,hours:[...data.hours,{day:0,start:8,end:10}]})).status,400);
  assert.equal((await send(data)).status,201);
  assert.equal(calls,1);
});
