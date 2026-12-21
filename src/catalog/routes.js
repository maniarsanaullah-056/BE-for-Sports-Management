import { z } from 'zod';
const small = z.string().trim().min(1).max(100);
const id = z.string().regex(/^[a-f0-9]{24}$/i);
const slug = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const timezone = z.string().max(100).refine(v => {
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; }
});
const count = z.number().int().min(0).max(10000);
const parking = z.object({ status:z.enum(['available','limited','nearby','unavailable']),
  paid:z.boolean().optional(), cars:count.optional(), bikes:count.optional(), notes:z.string().trim().max(500).optional() }).strict();
const venue = z.object({ name:small, address:z.string().trim().min(1).max(300), timezone, parking }).strict();
const schedule = z.array(z.object({ day: z.number().int().min(0).max(6),
  start: z.number().int().min(0).max(23), end: z.number().int().min(1).max(24) }).strict()).min(1).max(35)
  .refine(rows => rows.every((row,i)=>row.start<row.end && !rows.slice(0,i).some(other=>other.day===row.day&&row.start<other.end&&row.end>other.start)));
const space = z.object({ name:small, type:z.enum(['indoor','outdoor','ground']),
  sports:z.array(small).min(1).max(20).transform(v=>[...new Set(v.map(x=>x.toLowerCase()))]), minPlayers:count.min(1), maxPlayers:count.min(1),
  hourlyRateMinor:z.number().int().min(1).max(1e9), currency:z.string().regex(/^[A-Z]{3}$/), hours:schedule
}).strict().refine(v=>v.minPlayers<=v.maxPlayers);

export function installCatalogRoutes(router, { need, role }, service) {
  const owner = [need, role('owner')];
  const read = (schema,value,res) => { const x=schema.safeParse(value); if(!x.success)res.status(400).json({message:'Invalid input.'}); return x.success?x.data:null; };
  const missing = res => res.status(404).json({message:'Not found.'});
  const simple = doc => {
    const obj=typeof doc.toObject==='function'?doc.toObject():{...doc};
    delete obj.tenantId; delete obj.__v; delete obj.scheduleVersion; return obj;
  };
  const venues='/workspace/venues', spaces=venues+'/:venueId/spaces';
  router.get(venues,...owner,async(req,res)=>res.json({venues:await service.listVenues(req.actor.tenantId)}));
  router.post(venues,...owner,async(req,res)=>{
    const v=read(venue,req.body,res); if(!v)return;
    return res.status(201).json({venue:simple(await service.createVenue(req.actor.tenantId,v))});
  });
  router.put(venues+'/:venueId',...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const v=read(venue,req.body,res); if(!v)return;
    const found=await service.updateVenue(req.actor.tenantId,key,v);
    return found?res.json({venue:simple(found)}):missing(res);
  });
  router.delete(venues+'/:venueId',...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    return await service.archiveVenue(req.actor.tenantId,key)?res.status(204).end():missing(res);
  });
  router.get(spaces,...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const found=await service.listSpaces(req.actor.tenantId,key);
    return found?res.json({spaces:found.map(simple)}):missing(res);
  });
  router.post(spaces,...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const v=read(space,req.body,res); if(!v)return;
    const found=await service.createSpace(req.actor.tenantId,key,v);
    return found?res.status(201).json({space:simple(found)}):missing(res);
  });
  router.put(spaces+'/:spaceId',...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const item=read(id,req.params.spaceId,res); if(!item)return;
    const v=read(space,req.body,res); if(!v)return;
    const found=await service.updateSpace(req.actor.tenantId,key,item,v);
    return found?res.json({space:simple(found)}):missing(res);
  });
  router.delete(spaces+'/:spaceId',...owner,async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const item=read(id,req.params.spaceId,res); if(!item)return;
    return await service.archiveSpace(req.actor.tenantId,key,item)?res.status(204).end():missing(res);
  });
  router.get('/public/:slug/venues',async(req,res)=>{
    const key=read(slug,req.params.slug,res);if(!key)return;
    const found=await service.publicVenues(key);
    return found?res.json(found):missing(res);
  });
}
