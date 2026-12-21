import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import argon2 from 'argon2';
import { createApp } from '../src/app.js';
import { makeAuthRouter } from '../src/auth/routes.js';
import { hashPassword } from '../src/auth/service.js';

const pass = 'Only-for-test-012!';
async function setup(t, flags = {}) {
  const actors = { A: { id:'1', role:'owner', tenantId:'tenant-a' }, B:{ id:'2',role:'owner',tenantId:'tenant-b' }, Admin:{ id:'3',role:'super_admin',tenantId:null } };
  const sessions = new Map(), requests = new Map();
  const owners={ 'a@example.test':actors.A,'b@example.test':actors.B,'admin@example.test':actors.Admin };
  const service = {
    async login(email, password) {
      if (password !== pass || !owners[email]) return null;
      const user=owners[email], token='cookie-' + user.id;
      sessions.set(token,user); return { user,token,expiresAt:new Date(Date.now()+30000) };
    },
    session:async id=>sessions.get(id), logout:async id=>sessions.delete(id),
    consume:async (key,max)=>{ const n=(requests.get(key)||0)+1; requests.set(key,n); return {allowed:n<=max,retryAfter:60}; },
    workspace:async id=>({ id }), listBusinesses:async()=>[{id:'tenant-a'},{id:'tenant-b'}],
    acceptInvite:async()=>false
  };
  const server=createApp({authRouter:makeAuthRouter(service,flags)}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(r=>server.close(r)));
  const base='http://127.0.0.1:'+server.address().port+'/api';
  const login=(email,password=pass,origin)=>fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json',...(origin?{origin}:{})},body:JSON.stringify({email,password})});
  return { base, login, getCookie:r=>r.headers.get('set-cookie')?.split(';')[0] };
}
test('Argon2id password hashing is salted and verifies only the correct password',async()=>{
  const a=await hashPassword(pass),b=await hashPassword(pass);
  assert.match(a,/^\$argon2id\$/); assert.notEqual(a,b);
  assert.equal(await argon2.verify(a,pass),true);
  assert.equal(await argon2.verify(a,'incorrect'),false);
});
test('two owners only receive their own workspace; only Super Admin can list both',async t=>{
  const {base,login,getCookie}=await setup(t);
  assert.equal((await fetch(base+'/workspace')).status,401);
  const a=await login('a@example.test'), b=await login('b@example.test'), admin=await login('admin@example.test');
  assert.match(a.headers.get('set-cookie'),/HttpOnly/);
  assert.match(a.headers.get('set-cookie'),/SameSite=Lax/i);
  const hit=(path,r)=>fetch(base+path,{headers:{cookie:getCookie(r)}});
  assert.deepEqual(await (await hit('/workspace?tenantId=tenant-b',a)).json(),{workspace:{id:'tenant-a'}});
  assert.deepEqual(await (await hit('/workspace?tenantId=tenant-a',b)).json(),{workspace:{id:'tenant-b'}});
  assert.equal((await hit('/platform/businesses',a)).status,403);
  assert.equal((await hit('/workspace',admin)).status,403);
  assert.deepEqual(await (await hit('/platform/businesses',admin)).json(),{businesses:[{id:'tenant-a'},{id:'tenant-b'}]});
  await fetch(base+'/auth/logout',{method:'POST',headers:{cookie:getCookie(a)}});
  assert.equal((await hit('/auth/me',a)).status,401);
});
test('login rejects foreign origins and throttles repeated attempts',async t=>{
  const {login}=await setup(t);
  assert.equal((await login('a@example.test',pass,'https://foreign.example')).status,403);
  for(let i=0;i<8;i++) assert.equal((await login('a@example.test','wrong')).status,401);
  const limited=await login('a@example.test'); assert.equal(limited.status,429);
  assert.equal(limited.headers.get('retry-after'),'60');
});
test('production Super Admin authentication is blocked until MFA is implemented', async t=>{
  const {login}=await setup(t,{production:true,appOrigin:'https://app.example.test'});
  const admin=await login('admin@example.test',pass,'https://app.example.test');
  assert.equal(admin.status,403); assert.equal(admin.headers.get('set-cookie'),null);
  const owner=await login('a@example.test',pass,'https://app.example.test');
  assert.equal(owner.status,200); assert.match(owner.headers.get('set-cookie'),/Secure/);
});
