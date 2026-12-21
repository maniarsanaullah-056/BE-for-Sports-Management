import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Types} from 'mongoose';
import {openDatabase} from '../src/db.js';
import {initAuthModels} from '../src/auth/models.js';
import {initBookingModels} from '../src/booking/models.js';
import {initCatalogModels} from '../src/catalog/models.js';
import {initPaymentModel} from '../src/payments/models.js';
import {createPaymentService} from '../src/payments/service.js';
import {createOverviewService} from '../src/platform/overview.js';

const uri=process.env.SPORTS_TEST_MONGODB_URI;
test('replica transactions enforce receipt attribution and revoke only the suspended workspace sessions',
  {skip:!uri},async t=>{
    if(uri===process.env.MONGODB_URI)throw new Error('Use a disposable test-server URI, not the application URI.');
    const dbName='sports_backend_test_'+randomBytes(8).toString('hex');
    const db=await openDatabase({uri,dbName});
    t.after(async()=>{try{if(db.name===dbName)await db.dropDatabase();}finally{await db.close();}});
    const accounts=await initAuthModels(db);
    const catalog=await initCatalogModels(db);
    const booking=await initBookingModels(db);
    const payment=await initPaymentModel(db);
    const {Business,User,Session}=accounts;
    const {Booking}=booking;
    const a=await Business.create({name:'Example A',slug:'example-a'});
    const b=await Business.create({name:'Example B',slug:'example-b'});
    const admin=await User.create({email:'admin@example.test',role:'super_admin'});
    const oa=await User.create({email:'alpha@example.test',role:'owner',tenantId:a._id});
    const ob=await User.create({email:'beta@example.test',role:'owner',tenantId:b._id});
    const owner={id:String(oa._id),tenantId:String(a._id)};
    const other={id:String(ob._id),tenantId:String(b._id)};
    const platformActor={id:String(admin._id)};
    const fixture=new Date('2026-12-20T12:00:00Z');
    await Session.create([{userId:oa._id,digest:'fixture-a',expiresAt:new Date(Date.now()+3600000)},
      {userId:ob._id,digest:'fixture-b',expiresAt:new Date(Date.now()+3600000)}]);
    const row=await Booking.create({tenantId:a._id,venueId:new Types.ObjectId(),spaceId:new Types.ObjectId(),
      reference:'reference-fixture',idempotencyKey:'booking-fixture-key',requestDigest:'test-fixture',
      customerName:'Synthetic Guest',phone:'+923001234567',timezone:'Asia/Karachi',sport:'badminton',
      players:4,startUtc:fixture,endUtc:new Date(+fixture+3600000),status:'confirmed',quotedMinor:400000,currency:'PKR'});
    const id=String(row._id);
    const ledger=createPaymentService(db,Booking,payment,{clock:()=>fixture});
    const receipt=await ledger.record(owner,id,{kind:'final',method:'bank_transfer',amountMinor:450000,
      paidAt:'2026-12-20T11:00:00Z'},'receipt-key-aaaa');
    assert.equal(receipt.recordedEntry.status,'verified');
    assert.equal(receipt.recordedEntry.paidAt.toISOString(),'2026-12-20T11:00:00.000Z');
    await assert.rejects(ledger.read(other,id),{status:404});
    const refunds=await Promise.allSettled(['refund-key-aaa01','refund-key-aaa02'].map(key=>
      ledger.record(owner,id,{kind:'refund',method:'cash',amountMinor:30000,reason:'Overpayment'},key)));
    assert.equal(refunds.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(refunds.find(x=>x.status==='rejected').reason.status,409);
    assert.deepEqual(refunds.find(x=>x.status==='fulfilled').value.recordedEntry.allocations,
      [{receiptId:receipt.recordedEntry.id,amountMinor:30000}]);
    const first=await ledger.read(owner,id,{limit:1});
    assert.equal(first.hasMore,true);
    assert.equal(first.totals.netMinor,420000);
    assert.equal((await ledger.read(owner,id,{limit:1,after:first.nextCursor})).entries[0].kind,'refund');
    assert.equal((await ledger.collections(owner)).totals[0].netMinor,420000);
    assert.deepEqual((await ledger.collections(other)).totals,[]);

    const overview=await createOverviewService(db,accounts,catalog,booking);
    const key=String(a._id);
    const details=await overview.inspect(platformActor,key);
    assert.equal(details.bookingsByStatus.confirmed,1);
    assert(!JSON.stringify(details).includes('Synthetic Guest'));
    assert.equal((await overview.setStatus(platformActor,key,'suspended')).status,'suspended');
    assert.equal(await Session.countDocuments({userId:oa._id}),0);
    assert.equal(await Session.countDocuments({userId:ob._id}),1);
    assert.equal((await User.collection.findOne({_id:oa._id})).credentialVersion,1);
    await overview.setStatus(platformActor,key,'suspended');
    const Audit=db.model('PlatformAuditEvent');
    assert.equal(await Audit.countDocuments({tenantId:a._id,action:'read_business_details'}),1);
    assert.equal(await Audit.countDocuments({tenantId:a._id,action:'change_business_status'}),1);
  });
