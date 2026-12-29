import { beforeAll, afterAll, test, expect } from '@jest/globals';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { readConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { initModels } from '../src/models/index.js';
import { createAuthService } from '../src/services/auth.js';
import { createCatalogService } from '../src/services/catalog.js';
import { createUploader } from '../src/services/uploads.js';
import { createApp } from '../app.js';

let repl, db, models, app, catalog, auth, config, cookie, cricket, football, venue, equipment, service;
const origin='http://localhost:3000';
const admin='/api/v1/admin', pub='/api/v1/public';
const days=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const weeklyHours=Object.fromEntries(days.map(day=>[day,{openMin:600,closeMin:1680,closed:false}]));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ncQAAAABJRU5ErkJggg==','base64');
const get = path=>request(app).get(admin+path).set('Cookie',cookie);
const post = (path,body)=>request(app).post(admin+path).set('Cookie',cookie).set('Origin',origin).send(body);
const patch = (path,body)=>request(app).patch(admin+path).set('Cookie',cookie).set('Origin',origin).send(body);
const remove = path=>request(app).delete(admin+path).set('Cookie',cookie).set('Origin',origin);
const result = async (promise,status=201) => {
  const res=await promise;
  expect({status:res.status,error:res.body.error}).toEqual({status,error:undefined});
  return res.body.data;
};
beforeAll(async()=>{
  repl=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});
  config=readConfig({NODE_ENV:'test',MONGODB_URI:repl.getUri(),MONGODB_DB_NAME:'sports_catalog_test',
    JWT_SECRET:'isolated-catalog-test-secret-not-production-12345',BCRYPT_ROUNDS:'10'});
  db=await connectDatabase(config);
  models=await initModels(db);
  await models.Admin.create({name:'Test Admin',email:'admin@example.com',passwordHash:await bcrypt.hash('CatalogTest!123',10)});
  auth=await createAuthService(db,models,config);
  catalog=createCatalogService(db,models);
  app=createApp({config,auth,catalog,checkDatabase:async()=>true,uploader:createUploader({})});
  const login=await request(app).post('/api/v1/auth/login').set('Origin',origin)
    .send({email:'admin@example.com',password:'CatalogTest!123'});
  expect(login.status).toBe(200);
  cookie=login.headers['set-cookie'][0].split(';')[0];
},180000);
afterAll(async()=>{if(db)await db.close();if(repl)await repl.stop();},30000);

test('settings default and strict private controls',async()=>{
  const publicSettings=await result(request(app).get(pub+'/settings'),200);
  expect(publicSettings).toMatchObject({advancePercent:30,salesTaxPercent:0,cancellationPolicy:{freeBeforeHours:24,lateAdvancePercent:50}});
  expect(publicSettings).not.toHaveProperty('pendingExpiryHours');
  expect(publicSettings).not.toHaveProperty('singleton');
  const own=await result(get('/settings'),200);
  expect(own.pendingExpiryHours).toBe(6);
  expect((await request(app).get(admin+'/settings')).status).toBe(401);
  expect((await request(app).patch(admin+'/settings').set('Cookie',cookie).set('Origin','https://bad.example').send({salesTaxPercent:10})).status).toBe(403);
  expect((await patch('/settings',{salesTaxPercent:101})).status).toBe(400);
  expect((await patch('/settings',{currency:'USD'})).status).toBe(400);
  const changed=await result(patch('/settings',{businessName:'Test Sports',salesTaxPercent:10.25,advancePercent:35,
    paymentInstructions:{bank_transfer:'Account instructions'},socialLinks:{website:'https://example.com'},pendingExpiryHours:8}),200);
  expect(changed.salesTaxPercent).toBe(10.25);
  expect(changed.pendingExpiryHours).toBe(8);
  expect((await result(patch('/settings',{paymentInstructions:{cash:'Pay at desk'}}),200)).paymentInstructions)
    .toMatchObject({bank_transfer:'Account instructions',cash:'Pay at desk'});
});
test('sport and service CRUD, pagination, search, slug uniqueness',async()=>{
  expect((await request(app).post(admin+'/sports').set('Origin',origin).send({name:'Bad'})).status).toBe(401);
  cricket=await result(post('/sports',{name:'Cricket',slug:'cricket',description:'Outdoor sport'}));
  football=await result(post('/sports',{name:'Football',slug:'football'}));
  expect((await post('/sports',{name:'Cricket duplicate',slug:'cricket'})).status).toBe(409);
  service=await result(post('/services',{name:'Coaching',slug:'coaching'}));
  await result(patch('/services/'+service.id,{description:'Coaching service'}),200);
  expect((await result(get('/services/'+service.id),200)).description).toBe('Coaching service');
  const page=await request(app).get(pub+'/sports?page=1&limit=1&sort=name');
  expect(page.body.meta).toEqual({page:1,limit:1,total:2});
  expect(page.body.data[0].name).toBe('Cricket');
  expect((await request(app).get(pub+'/sports?search=.*')).body.data).toHaveLength(0);
  expect((await request(app).get(pub+'/sports?limit=101')).status).toBe(400);
  expect((await request(app).get(pub+'/sports?sort=passwordHash')).status).toBe(400);
  expect((await request(app).get(pub+'/sports?search[$ne]=foo')).status).toBe(400);
  expect((await request(app).get(pub+'/services')).body.data).toHaveLength(1);
});
test('venue validation, relationships, overnight hours and public filters',async()=>{
  const body={name:'North Court',slug:'north-court',area:'North Karachi',address:'Example Road',capacity:12,
    sports:[{sportId:cricket.id,hourlyRate:2500},{sportId:football.id,hourlyRate:2000}],weeklyHours};
  expect((await post('/venues',{...body,sports:[{sportId:'000000000000000000000000',hourlyRate:10}]})).status).toBe(400);
  expect((await post('/venues',{...body,sports:[{sportId:cricket.id,hourlyRate:120.5}]})).status).toBe(400);
  expect((await post('/venues',{...body,weeklyHours:{...weeklyHours,monday:{openMin:615,closeMin:1680,closed:false}}})).status).toBe(400);
  expect((await post('/venues',{...body,weeklyHours:{...weeklyHours,monday:{openMin:600,closeMin:1830,closed:false}}})).status).toBe(400);
  expect((await post('/venues',{...body,sports:[body.sports[0],body.sports[0]]})).status).toBe(400);
  venue=await result(post('/venues',body));
  expect(venue.weeklyHours.monday.closeMin).toBe(1680);
  expect(venue).not.toHaveProperty('allocationVersion');
  const found=await request(app).get(pub+'/venues').query({sportId:cricket.id,area:'north karachi'});
  expect(found.body.meta.total).toBe(1);
  expect(found.body.data[0].id).toBe(venue.id);
  expect((await request(app).get(pub+'/venues?area=South')).body.meta.total).toBe(0);
  expect((await result(request(app).get(pub+'/venues/north-court'),200)).equipment).toEqual([]);
});
test('equipment validation, public venue detail, and reference-preserving deletes',async()=>{
  expect((await post('/equipment',{venueId:venue.id,sportId:'000000000000000000000000',name:'Bat',rentPrice:100,stock:2})).status).toBe(400);
  expect((await post('/equipment',{venueId:venue.id,sportId:cricket.id,name:'Bat',rentPrice:100,stock:1.5})).status).toBe(400);
  equipment=await result(post('/equipment',{venueId:venue.id,sportId:cricket.id,name:'Bat',rentPrice:100,stock:2}));
  expect((await result(patch('/equipment/'+equipment.id,{stock:3}),200)).stock).toBe(3);
  expect((await result(request(app).get(pub+'/venues/north-court'),200)).equipment[0]).toMatchObject({name:'Bat',rentPrice:100,stock:3});
  expect((await patch('/venues/'+venue.id,{sports:[{sportId:football.id,hourlyRate:2200}]})).status).toBe(409);
  await result(remove('/equipment/'+equipment.id),200);
  expect((await result(request(app).get(pub+'/venues/north-court'),200)).equipment).toEqual([]);
  expect((await result(get('/equipment/'+equipment.id),200)).isActive).toBe(false);
  await result(patch('/venues/'+venue.id,{sports:[{sportId:football.id,hourlyRate:2200}]}),200);
  await result(remove('/sports/'+football.id),200);
  expect((await request(app).get(pub+'/venues/north-court')).status).toBe(404);
  expect((await request(app).get(pub+'/venues')).body.meta.total).toBe(0);
  await result(patch('/sports/'+football.id,{isActive:true}),200);
  expect((await request(app).get(pub+'/venues/north-court')).status).toBe(200);
  await result(remove('/venues/'+venue.id),200);
  expect((await request(app).get(pub+'/venues/north-court')).status).toBe(404);
  expect((await result(get('/venues/'+venue.id),200)).isActive).toBe(false);
  await result(remove('/services/'+service.id),200);
  expect((await request(app).get(pub+'/services')).body.data).toEqual([]);
  expect(await models.AuditLog.countDocuments({action:'catalog.delete'})).toBe(4);
  expect(await models.AuditLog.countDocuments({action:'settings.update'})).toBe(2);
});
test('upload rejects spoofed files and reports unconfigured storage; successful adapter output audited',async()=>{
  const upload = (server,bytes,name,type) => request(server).post(admin+'/uploads').set('Origin',origin).set('Cookie',cookie)
    .attach('image',bytes,{filename:name,contentType:type});
  expect((await upload(app,Buffer.from('not png'),'fake.png','image/png')).status).toBe(400);
  expect((await upload(app,png,'example.png','image/png')).status).toBe(503);
  expect((await upload(app,Buffer.alloc(5*1024*1024+1),'large.png','image/png')).status).toBe(400);
  const mocked=createApp({config,auth,catalog,checkDatabase:async()=>true,uploader:{
    upload:async()=>({url:'https://example.com/image.png',publicId:'isolated-test-image'}),remove:async()=>{},
  }});
  expect(await result(upload(mocked,png,'example.png','image/png'))).toEqual({url:'https://example.com/image.png',publicId:'isolated-test-image'});
  expect(await models.AuditLog.countDocuments({action:'catalog.image_uploaded'})).toBe(1);
});
