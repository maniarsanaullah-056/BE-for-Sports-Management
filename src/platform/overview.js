import {Schema} from 'mongoose';
export async function createOverviewService(db,{Business},{Venue},{Booking}){
  const schema=new Schema({actorId:{type:Schema.Types.ObjectId,ref:'User',required:true},
    action:{type:String,required:true,enum:['read_platform_overview']},at:{type:Date,required:true}},{strict:'throw'});
  schema.index({actorId:1,at:-1});
  const Audit=db.model('PlatformAuditEvent',schema);
  await Audit.createCollection();await Audit.createIndexes();
  return async actor=>{
    const businesses=await Business.find().select('name slug status createdAt updatedAt').sort({createdAt:-1}).limit(100).lean();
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
      const id=String(x._id), v=vMap.get(id),b=bMap.get(id);
      const latest=Math.max(+x.updatedAt||0,+v?.at||0,+b?.at||0);
      return {id,name:x.name,slug:x.slug,status:x.status,venueCount:v?.total||0,activeVenueCount:v?.active||0,bookingCount:b?.total||0,
        pendingCount:b?.pending||0,confirmedCount:b?.confirmed||0,completedCount:b?.completed||0,lastActivityAt:latest?new Date(latest):null};
    });
    await Audit.create({actorId:actor.id,action:'read_platform_overview',at:new Date()});
    return {businesses:rows,totals:{businessCount,activeBusinessCount,venueCount,bookingCount},truncated:businessCount>rows.length};
  };
}
export function installOverviewRoutes(router,{need,role},loadOverview){
  router.get('/platform/overview',need,role('super_admin'),async(req,res)=>res.json(await loadOverview(req.actor)));
}
