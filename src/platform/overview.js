import {Schema,Types} from 'mongoose';
import {z} from 'zod';

const businessIdSchema=z.string().regex(/^[a-f0-9]{24}$/i);
const statusSchema=z.object({status:z.enum(['active','suspended'])}).strict();
const selector='name slug status createdAt updatedAt';
const missing=()=>Object.assign(new Error('Business not found.'),{status:404});

export async function createOverviewService(db,{Business,User,Session},{Venue},{Booking}){
  const schema=new Schema({
    actorId:{type:Schema.Types.ObjectId,ref:'User',required:true},
    action:{type:String,required:true,enum:['read_platform_overview','read_business_details','change_business_status']},
    tenantId:{type:Schema.Types.ObjectId,ref:'Business'},fromStatus:String,toStatus:String,
    at:{type:Date,required:true}
  },{strict:'throw'});
  schema.index({actorId:1,at:-1});
  schema.index({tenantId:1,at:-1});
  const Audit=db.model('PlatformAuditEvent',schema);
  await Audit.createCollection();await Audit.createIndexes();

  const loadOverview=async actor=>{
    const businesses=await Business.find().select(selector).sort({createdAt:-1}).limit(100).lean();
    const ids=businesses.map(x=>x._id);
    const [venues,bookings,businessCount,activeBusinessCount,venueCount,bookingCount]=await Promise.all([
      Venue.aggregate([{$match:{tenantId:{$in:ids}}},{$group:{_id:'$tenantId',total:{$sum:1},active:{$sum:{$cond:['$active',1,0]}},at:{$max:'$updatedAt'}}}]),
      Booking.aggregate([{$match:{tenantId:{$in:ids}}},{$group:{_id:'$tenantId',total:{$sum:1},
        pending:{$sum:{$cond:[{$and:[{$eq:['$status','pending']},{$gt:['$expiresAt',new Date()]}]},1,0]}},
        confirmed:{$sum:{$cond:[{$eq:['$status','confirmed']},1,0]}},completed:{$sum:{$cond:[{$eq:['$status','completed']},1,0]}},at:{$max:'$updatedAt'}}}]),
      Business.countDocuments(),Business.countDocuments({status:'active'}),Venue.countDocuments(),Booking.countDocuments()
    ]);
    const byId=rows=>new Map(rows.map(x=>[String(x._id),x])),vMap=byId(venues),bMap=byId(bookings);
    const rows=businesses.map(x=>{
      const id=String(x._id),v=vMap.get(id),b=bMap.get(id);
      const latest=Math.max(+x.updatedAt||0,+v?.at||0,+b?.at||0);
      return {id,name:x.name,slug:x.slug,status:x.status,venueCount:v?.total||0,activeVenueCount:v?.active||0,bookingCount:b?.total||0,
        pendingCount:b?.pending||0,confirmedCount:b?.confirmed||0,completedCount:b?.completed||0,lastActivityAt:latest?new Date(latest):null};
    });
    await Audit.create({actorId:actor.id,action:'read_platform_overview',at:new Date()});
    return {businesses:rows,totals:{businessCount,activeBusinessCount,venueCount,bookingCount},truncated:businessCount>rows.length};
  };

  loadOverview.inspect=async(actor,id)=>{
    const tenantId=new Types.ObjectId(id);
    const business=await Business.findById(tenantId).select(selector).lean();
    if(!business)throw missing();
    const now=new Date();
    const [venues,totalVenues,bookingStatuses]=await Promise.all([
      Venue.find({tenantId}).select('name active timezone updatedAt').sort({name:1}).limit(100).lean(),
      Venue.countDocuments({tenantId}),
      Booking.aggregate([
        {$match:{tenantId}},
        {$group:{_id:{$cond:[{$and:[{$eq:['$status','pending']},{$lte:['$expiresAt',now]}]},'expired','$status']},
          count:{$sum:1},lastActivityAt:{$max:'$updatedAt'}}}
      ])
    ]);
    await Audit.create({actorId:actor.id,action:'read_business_details',tenantId,at:now});
    const lastSeen=Math.max(+business.updatedAt||0,...venues.map(v=>+v.updatedAt||0),...bookingStatuses.map(b=>+b.lastActivityAt||0));
    return {business:{id:String(business._id),name:business.name,slug:business.slug,status:business.status,
      createdAt:business.createdAt,updatedAt:business.updatedAt,lastActivityAt:lastSeen?new Date(lastSeen):null},
      venues:venues.map(x=>({id:String(x._id),name:x.name,active:x.active,timezone:x.timezone})),totalVenues,
      bookingsByStatus:Object.fromEntries(bookingStatuses.map(x=>[x._id,x.count]))};
  };

  loadOverview.setStatus=(actor,id,status)=>db.transaction(async session=>{
    const business=await Business.findById(id).select(selector).session(session);
    if(!business)throw missing();
    const fromStatus=business.status;
    if(fromStatus!==status){
      business.status=status;
      await business.save({session});
      const scope={role:'owner',tenantId:business._id};
      const owners=await User.find(scope).select('_id').session(session).lean();
      if(owners.length){
        // The native write also works before the auth schema adds credentialVersion.
        await User.collection.updateMany(scope,{$inc:{credentialVersion:1}},{session});
        await Session.deleteMany({userId:{$in:owners.map(u=>u._id)}},{session});
      }
      await Audit.create([{actorId:actor.id,action:'change_business_status',tenantId:business._id,
        fromStatus,toStatus:status,at:new Date()}],{session});
    }
    return {id:String(business._id),name:business.name,slug:business.slug,status:business.status};
  });
  return loadOverview;
}

export function installOverviewRoutes(router,{need,role},loadOverview){
  const admin=[need,role('super_admin')];
  const handle=fn=>async(req,res)=>{
    try{return await fn(req,res);}
    catch(e){if(e.status===404)return res.status(404).json({message:e.message});throw e;}
  };
  router.get('/platform/overview',...admin,async(req,res)=>res.json(await loadOverview(req.actor)));
  router.get('/platform/businesses/:businessId',...admin,handle(async(req,res)=>{
    const id=businessIdSchema.safeParse(req.params.businessId);
    if(!id.success)return res.status(400).json({message:'Invalid business ID.'});
    return res.json(await loadOverview.inspect(req.actor,id.data));
  }));
  router.put('/platform/businesses/:businessId/status',...admin,handle(async(req,res)=>{
    const id=businessIdSchema.safeParse(req.params.businessId),body=statusSchema.safeParse(req.body);
    if(!id.success||!body.success)return res.status(400).json({message:'Invalid business status request.'});
    return res.json({business:await loadOverview.setStatus(req.actor,id.data,body.data.status)});
  }));
}
