import { isIP } from 'node:net';
import { z } from 'zod';
const small = z.string().trim().min(1).max(100);
const id = z.string().regex(/^[a-f0-9]{24}$/i);
const slug = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const timezone = z.string().max(100).refine(v => {
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; }
});
const count = z.number().int().min(0).max(10000);
const photo = z.string().trim().min(1).max(2048).refine(raw => {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^\[|\]$|\.$/g, '');
    return url.protocol === 'https:' && !url.username && !url.password &&
      host.includes('.') && !isIP(host) && !/\.(?:local|internal|localhost|test|invalid|onion)$/i.test(host);
  } catch { return false; }
});
const parking = z.object({ status:z.enum(['available','limited','nearby','unavailable']),
  paid:z.boolean().optional(), cars:count.optional(), bikes:count.optional(), notes:z.string().trim().max(500).optional(),
  entrance:z.string().trim().max(250).optional(), restrictions:z.string().trim().max(500).optional(),
  feeMinor:z.number().int().min(0).max(1e9).optional(), feeCurrency:z.string().regex(/^[A-Z]{3}$/).optional()
}).strict().refine(v => v.feeMinor === undefined ? v.feeCurrency === undefined : v.paid === true && v.feeCurrency !== undefined);
const venue = z.object({ name:small, address:z.string().trim().min(1).max(300), timezone, parking, photos:z.array(photo).max(8).optional(),
  area:z.string().trim().max(120).optional(), facilities:z.array(z.string().trim().min(1).max(60)).max(12).optional(), directoryListed:z.boolean().optional() }).strict();
const directoryQuery = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(['indoor', 'outdoor', 'ground']).optional(),
  cursor: id.optional()
}).strict();
const schedule = z.array(z.object({ day: z.number().int().min(0).max(6),
  start: z.number().int().min(0).max(23), end: z.number().int().min(1).max(24) }).strict()).min(1).max(35)
  .refine(rows => rows.every((row,i)=>row.start<row.end && !rows.slice(0,i).some(other=>other.day===row.day&&row.start<other.end&&row.end>other.start)));
const space = z.object({ name:small, type:z.enum(['indoor','outdoor','ground']),
  sports:z.array(small).min(1).max(20).transform(v=>[...new Set(v.map(x=>x.toLowerCase()))]), minPlayers:count.min(1), maxPlayers:count.min(1),
  hourlyRateMinor:z.number().int().min(1).max(1e9), currency:z.string().regex(/^[A-Z]{3}$/), hours:schedule
}).strict().refine(v=>v.minPlayers<=v.maxPlayers);

export function installCatalogRoutes(router, { need, role, limit }, service) {
  const owner = [need, role('owner')];
  const read = (schema,value,res) => { const x=schema.safeParse(value); if(!x.success)res.status(400).json({message:'Invalid input.'}); return x.success?x.data:null; };
  const missing = res => res.status(404).json({message:'Not found.'});
  const simple = doc => {
    const obj=typeof doc.toObject==='function'?doc.toObject():{...doc};
    delete obj.tenantId; delete obj.__v; delete obj.scheduleVersion; return obj;
  };
  const guarded = fn => async (req, res) => {
    try { return await fn(req, res); }
    catch (error) {
      if (error.code !== 'CATALOG_SCHEDULE_CONFLICT') throw error;
      return res.status(409).json({ message:error.message, code:error.code,
        reservations:error.reservations, truncated:error.truncated });
    }
  };
  const venues='/workspace/venues', spaces=venues+'/:venueId/spaces';
  router.get(venues,...owner,async(req,res)=>res.json({venues:await service.listVenues(req.actor.tenantId)}));
  router.post(venues,...owner,async(req,res)=>{
    const v=read(venue,req.body,res); if(!v)return;
    return res.status(201).json({venue:simple(await service.createVenue(req.actor.tenantId,v))});
  });
  router.put(venues+'/:venueId',...owner,guarded(async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const v=read(venue,req.body,res); if(!v)return;
    const found=await service.updateVenue(req.actor.tenantId,key,v);
    return found?res.json({venue:simple(found)}):missing(res);
  }));
  router.delete(venues+'/:venueId',...owner,guarded(async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    return await service.archiveVenue(req.actor.tenantId,key)?res.status(204).end():missing(res);
  }));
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
  router.put(spaces+'/:spaceId',...owner,guarded(async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const item=read(id,req.params.spaceId,res); if(!item)return;
    const v=read(space,req.body,res); if(!v)return;
    const found=await service.updateSpace(req.actor.tenantId,key,item,v);
    return found?res.json({space:simple(found)}):missing(res);
  }));
  router.delete(spaces+'/:spaceId',...owner,guarded(async(req,res)=>{
    const key=read(id,req.params.venueId,res); if(!key)return;
    const item=read(id,req.params.spaceId,res); if(!item)return;
    return await service.archiveSpace(req.actor.tenantId,key,item)?res.status(204).end():missing(res);
  }));
  router.get(venues+'/:venueId/reservations',...owner,async(req,res)=>{
    const venueId=read(id,req.params.venueId,res);if(!venueId)return;
    const found=await service.upcomingReservations(req.actor.tenantId,venueId);
    return found?res.json(found):missing(res);
  });
  router.get(spaces+'/:spaceId/reservations',...owner,async(req,res)=>{
    const venueId=read(id,req.params.venueId,res);if(!venueId)return;
    const spaceId=read(id,req.params.spaceId,res);if(!spaceId)return;
    const found=await service.upcomingReservations(req.actor.tenantId,venueId,spaceId);
    return found?res.json(found):missing(res);
  });
  router.get('/public/discovery', async (req, res) => {
    if (!await limit(res, 'directory-ip:' + req.ip, 60, 60_000)) return;
    const query = read(directoryQuery, req.query, res);
    if (!query) return;
    return res.json(await service.discovery(query));
  });
  router.get('/public/:slug/venues',async(req,res)=>{
    const key=read(slug,req.params.slug,res);if(!key)return;
    const found=await service.publicVenues(key);
    return found?res.json(found):missing(res);
  });
}
