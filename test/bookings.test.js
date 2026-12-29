import {beforeAll,afterAll,test,expect} from '@jest/globals';
import request from 'supertest';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {readConfig} from '../src/config/env.js';
import {connectDatabase} from '../src/config/database.js';
import {initModels} from '../src/models/index.js';
import {createBookingService} from '../src/services/bookings.js';
import {createApp} from '../app.js';

let repl,db,m,app,venue,sport,equipment,venue2;
const pub='/api/v1/public';
const clock=()=>new Date('2026-12-28T00:00:00Z');
const fullHours=Object.fromEntries(['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(d=>[d,{openMin:0,closeMin:1800,closed:false}]));
const input=(params={})=>({name:'Test Client',phone:'03001234567',venueId:String(venue._id),sportId:String(sport._id),
  date:'2026-12-29',startMin:600,endMin:660,players:4,equipmentMode:'own',equipment:[],...params});
const post=(path,body)=>request(app).post(pub+path).send(body);
beforeAll(async()=>{
  repl=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});
  const config=readConfig({NODE_ENV:'test',MONGODB_URI:repl.getUri(),MONGODB_DB_NAME:'sports_booking_test',
    JWT_SECRET:'booking-tests-only-secret-12345678901234567890',BCRYPT_ROUNDS:'10'});
  db=await connectDatabase(config);m=await initModels(db);
  sport=await m.Sport.create({name:'Cricket',slug:'cricket'});
  const data={area:'North',address:'Test Road',capacity:8,sports:[{sportId:sport._id,hourlyRate:2000}],weeklyHours:fullHours};
  venue=await m.Venue.create({...data,name:'Court 1',slug:'court-1'});
  venue2=await m.Venue.create({...data,name:'Court 2',slug:'court-2'});
  equipment=await m.Equipment.create({venueId:venue._id,sportId:sport._id,name:'Bat',rentPrice:100,stock:2});
  await m.Setting.updateOne({singleton:'business'},{$set:{salesTaxPercent:10}});
  app=createApp({config,auth:{},checkDatabase:async()=>true,bookings:createBookingService(db,m,{clock})});
},180000);
afterAll(async()=>{if(db)await db.close();if(repl)await repl.stop();},30000);
test('quote is server priced and validated without allocating or trusting totals',async()=>{
  const rent=input({equipmentMode:'rent',equipment:[{equipmentId:String(equipment._id),qty:2}]});
  const q=await post('/bookings/quote',rent);
  expect(q.body.data).toMatchObject({venueCharge:2000,equipmentCharge:200,subtotal:2200,tax:220,total:2420,advance:726});
  expect(await m.SlotLock.countDocuments()).toBe(0);
  expect((await post('/bookings/quote',{...rent,total:1})).status).toBe(400);
  expect((await post('/bookings/quote',{...rent,players:9})).body.error.code).toBe('CAPACITY_EXCEEDED');
  expect((await post('/bookings/quote',{...rent,date:'2026-12-27'})).body.error.code).toBe('INVALID_TIME');
  expect((await post('/bookings/quote',{...rent,equipment:[{equipmentId:String(equipment._id),qty:3}]})).body.error.code).toBe('EQUIPMENT_STOCK');
});
test('concurrent requests lock the absolute slot: one wins, other court remains free',async()=>{
  const [a,b]=await Promise.all([post('/bookings',input()),post('/bookings',input())]);
  expect([a.status,b.status].sort()).toEqual([201,409]);
  expect((a.status===409?a:b).body.error.code).toBe('SLOT_TAKEN');
  const good=a.status===201?a:b;
  expect(good.body.data.bookingCode).toMatch(/^SP-2026-\d{6}$/);
  expect(good.body.data.status).toBe('pending');
  expect(await m.SlotLock.countDocuments({venueId:venue._id})).toBe(2);
  const separate=await post('/bookings',input({venueId:String(venue2._id)}));
  expect(separate.status).toBe(201);
  expect(separate.body.data.bookingCode).not.toBe(good.body.data.bookingCode);
  const availability=await request(app).get(pub+'/venues/'+venue._id+'/availability?date=2026-12-29');
  expect(availability.body.data.busy).toEqual([{startMin:600,endMin:660}]);
  const track=await post('/bookings/track',{bookingCode:good.body.data.bookingCode,phone:'+92 300 1234567'});
  expect(track.status).toBe(200);
  const wrongPhone=await post('/bookings/track',{bookingCode:good.body.data.bookingCode,phone:'03000000000'});
  const wrongCode=await post('/bookings/track',{bookingCode:'SP-2026-999999',phone:'03001234567'});
  expect(wrongPhone.body).toEqual(wrongCode.body);
  expect(wrongPhone.status).toBe(404);
});
test('cross-midnight locks collide on the next date; stored pricing and tax never change',async()=>{
  const original=await post('/bookings',input({startMin:1410,endMin:1500,equipmentMode:'rent',equipment:[{equipmentId:String(equipment._id),qty:1}]}));
  expect(original.status).toBe(201);
  const conflict=await post('/bookings',input({date:'2026-12-30',startMin:0,endMin:30}));
  expect(conflict.status).toBe(409);
  await m.Setting.updateOne({singleton:'business'},{$set:{salesTaxPercent:25}});
  await m.Venue.updateOne({_id:venue._id},{$set:{'sports.0.hourlyRate':9999}});
  const tracked=await post('/bookings/track',{bookingCode:original.body.data.bookingCode,phone:'03001234567'});
  expect(tracked.body.data.breakdown).toEqual(original.body.data.breakdown);
});
