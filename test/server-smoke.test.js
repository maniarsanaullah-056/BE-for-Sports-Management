import {test,expect} from '@jest/globals';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import net from 'node:net';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {connectDatabase} from '../src/config/database.js';
import {readConfig} from '../src/config/env.js';
const exec=promisify(execFile);
async function freePort(){
  const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const {port}=server.address();await new Promise(resolve=>server.close(resolve));return port;
}
test('real server entry point and repeatable sample seed against isolated replica-set',async()=>{
  const repl=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});
  let child,db;
  const origin='http://localhost:3000';
  const env={...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(await freePort()),MONGODB_URI:repl.getUri(),MONGODB_DB_NAME:'sports_smoke_test',
    JWT_SECRET:'test-only-server-secret-abcdefghijklmnop',BCRYPT_ROUNDS:'10',APP_ORIGIN:origin,ADMIN_NAME:'Test Admin',ADMIN_EMAIL:'smoke@example.com',ADMIN_PASSWORD:'SmokeTest!123'};
  try{
    await exec(process.execPath,['src/seed/index.js','--sample'],{env});
    await exec(process.execPath,['src/seed/index.js','--sample'],{env:{...env,ADMIN_PASSWORD:'DifferentTest!123'}});
    db=await connectDatabase(readConfig(env));
    expect(await db.collection('admins').countDocuments()).toBe(1);
    expect(await db.collection('venues').countDocuments()).toBe(3);
    expect(await db.collection('equipment').countDocuments()).toBe(3);
    await db.close();db=null;
    child=spawn(process.execPath,['server.js'],{env,stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Server startup timed out.')),30000);
      child.once('exit',code=>{clearTimeout(timer);reject(new Error('Server exited '+code));});
      child.stdout.on('data',chunk=>{if(String(chunk).includes('Sports API listening')){clearTimeout(timer);resolve();}});
    });
    const base='http://127.0.0.1:'+env.PORT+'/api/v1';
    const health=await fetch(base+'/health');expect(health.status).toBe(200);
    expect((await health.json()).data.database).toBe('ready');
    const venues=await fetch(base+'/public/venues');expect((await venues.json()).meta.total).toBe(3);
    const login=await fetch(base+'/auth/login',{method:'POST',headers:{'Origin':origin,'Content-Type':'application/json'},
      body:JSON.stringify({email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD})});
    expect(login.status).toBe(200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const dashboard=await fetch(base+'/admin/dashboard',{headers:{Cookie:cookie}});
    expect(dashboard.status).toBe(200);
    expect((await dashboard.json()).data.netProfit).toBe(0);
    expect((await fetch(base+'/admin/venues')).status).toBe(401);
  }finally{
    if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit').catch(()=>{});}
    if(db)await db.close();await repl.stop();
  }
},180000);
