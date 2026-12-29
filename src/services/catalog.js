import { ApiError } from '../utils/http.js';
import { catalogRecord, exactSearch, literalSearch, listSort, publicSetting } from '../utils/catalog.js';

const notFound = label => new ApiError(404, 'NOT_FOUND', label + ' not found.');
const invalidReference = message => new ApiError(400, 'INVALID_REFERENCE', message);
const labels = { sports: 'Sport', services: 'Service', venues: 'Venue', equipment: 'Equipment' };
export function createCatalogService(db, models) {
  const { Sport, Service, Venue, Equipment, Setting, AuditLog, Booking } = models;
  const byType = { sports: Sport, services: Service, venues: Venue, equipment: Equipment };
  const queryFilter = (type, query, publicOnly) => {
    const filter = {};
    if (publicOnly) filter.isActive = true;
    else if (query.isActive !== undefined) filter.isActive = query.isActive;
    if (query.sportId) filter[type === 'venues' ? 'sports.sportId' : 'sportId'] = query.sportId;
    if (query.venueId) filter.venueId = query.venueId;
    if (query.area) filter.area = exactSearch(query.area);
    if (query.search) {
      const search = literalSearch(query.search);
      const fields = type === 'venues' ? ['name','slug','area','address','description'] :
        type === 'equipment' ? ['name'] : ['name','slug','description'];
      filter.$or = fields.map(key => ({ [key]: search }));
    }
    return filter;
  };
  async function activeSportIds() { return (await Sport.find({isActive:true}).select('_id').lean()).map(doc=>String(doc._id)); }
  const visibleVenue = (row, activeIds) => ({ ...catalogRecord(row),
    sports: row.sports.filter(rate => activeIds.includes(String(rate.sportId))) });
  async function list(type, query, publicOnly = false) {
    const filter = queryFilter(type, query, publicOnly);
    let activeIds;
    if (type === 'venues' && publicOnly) {
      activeIds = await activeSportIds();
      filter['sports.sportId'] = { $in: query.sportId ? activeIds.filter(id=>id===query.sportId) : activeIds };
    }
    const [rows, total] = await Promise.all([
      byType[type].find(filter).sort(listSort(query.sort)).skip((query.page-1)*query.limit).limit(query.limit).lean(),
      byType[type].countDocuments(filter),
    ]);
    return { data: rows.map(row => activeIds ? visibleVenue(row,activeIds) : catalogRecord(row)),
      meta: { page: query.page, limit: query.limit, total } };
  }
  async function venueDetail(slug) {
    const row = await Venue.findOne({ slug, isActive: true }).lean();
    if (!row) throw notFound('Venue');
    const activeIds = await activeSportIds();
    const venue = visibleVenue(row, activeIds);
    if (!venue.sports.length) throw notFound('Venue');
    const equipment = await Equipment.find({ venueId: row._id, sportId: { $in: venue.sports.map(rate=>rate.sportId) }, isActive: true }).sort({name:1,_id:1}).lean();
    return { ...venue, equipment: equipment.map(catalogRecord) };
  }
  async function detail(type,id) {
    const row = await byType[type].findById(id).lean();
    if (!row) throw notFound(labels[type]);
    return catalogRecord(row);
  }
  async function checkReferences(type, candidate, session, before) {
    if (type === 'venues') {
      const ids = candidate.sports.map(rate=>String(rate.sportId));
      const current = before?.sports.map(rate=>String(rate.sportId)) || [];
      const newIds = candidate.isActive === false ? ids : ids.filter(id=>!current.includes(id) || before?.isActive === false);
      const count = await Sport.countDocuments({ _id: { $in: ids } }).session(session);
      if (count !== ids.length) throw invalidReference('Every venue sport must exist.');
      if (candidate.isActive !== false && newIds.length && await Sport.countDocuments({_id:{$in:newIds},isActive:true}).session(session) !== newIds.length) {
        throw invalidReference('Select active sports for this venue.');
      }
      if (before) {
        const removed = current.filter(id=>!ids.includes(id));
        if (removed.length && await Equipment.exists({ venueId: before._id, sportId: {$in:removed}, isActive:true }).session(session)) {
          throw new ApiError(409,'REFERENCE_IN_USE','Deactivate the affected rental equipment before removing its sport.');
        }
      }
    }
    if (type === 'equipment') {
      const venue = await Venue.findByIdAndUpdate(candidate.venueId,{$inc:{allocationVersion:1}},{session,new:true});
      const sport = await Sport.findById(candidate.sportId).session(session);
      if (!venue || !sport || !venue.sports.some(rate=>String(rate.sportId)===String(candidate.sportId))) {
        throw invalidReference('The equipment sport must be offered by its venue.');
      }
      if (candidate.isActive !== false && (!venue.isActive || !sport.isActive)) throw invalidReference('Select an active venue and sport.');
      if (before && Booking) {
        const reservations=await Booking.find({status:{$in:['pending','confirmed']},endAt:{$gt:new Date()},
          'equipment.equipmentId':before._id}).select('startAt endAt equipment').session(session).lean();
        if(reservations.length&&
          (String(before.venueId)!==String(candidate.venueId)||String(before.sportId)!==String(candidate.sportId))){
          throw new ApiError(409,'EQUIPMENT_IN_USE','Rental equipment with future bookings cannot be moved.');
        }
        const events=[];
        for(const b of reservations){
          const qty=b.equipment.filter(e=>String(e.equipmentId)===String(before._id)).reduce((n,e)=>n+e.qty,0);
          events.push({at:Number(b.startAt),delta:qty},{at:Number(b.endAt),delta:-qty});
        }
        let held=0;
        for(const event of events.sort((a,b)=>a.at-b.at||a.delta-b.delta)){
          held+=event.delta;
          if(held>candidate.stock)throw new ApiError(409,'EQUIPMENT_STOCK','Stock cannot be reduced below existing rentals.');
        }
      }
    }
  }
  async function audit(adminId, action, entity, entityId, session) {
    await AuditLog.create([{ adminId, action, entity, entityId }], { session });
  }
  async function mutate(type, id, input, adminId, action) {
    const Model = byType[type], label = labels[type];
    let result;
    try {
      await db.transaction(async session => {
        const existing = id ? await Model.findById(id).select(['venues','equipment'].includes(type) ? '+allocationVersion' : '').session(session) : null;
        if (id && !existing) throw notFound(label);
        if (action === 'delete') {
          if (!existing.isActive) { result = catalogRecord(existing); return; }
          existing.isActive = false;
        } else if (existing) {
          const candidate = {...existing.toObject(),...input};
          await checkReferences(type,candidate,session,existing);
          existing.set(input);
        }
        if (existing) {
          if (['venues','equipment'].includes(type)) {
            // A future allocation transaction writes the same document version to serialize against catalog changes.
            existing.$inc('allocationVersion',1);
            await existing.save({session});
            result = catalogRecord(existing);
          } else {
            await existing.save({ session }); result = catalogRecord(existing);
          }
        } else {
          await checkReferences(type,input,session);
          const [created] = await Model.create([input],{session});
          result = catalogRecord(created);
        }
        await audit(adminId,'catalog.'+action,label,result.id,session);
      });
    } catch (error) {
      if (error.code === 11000) throw new ApiError(409,'DUPLICATE','This slug is already in use.');
      throw error;
    }
    return result;
  }
  async function settings(publicOnly = false) {
    const row = await Setting.findOne({singleton:'business'}).lean();
    if (!row) throw new ApiError(503,'SETTINGS_UNAVAILABLE','Business settings are not initialized.');
    const record = catalogRecord(row);
    return publicOnly ? publicSetting(record) : record;
  }
  async function updateSettings(input, adminId) {
    let result;
    await db.transaction(async session => {
      const row = await Setting.findOne({singleton:'business'}).session(session);
      if (!row) throw new ApiError(503,'SETTINGS_UNAVAILABLE','Business settings are not initialized.');
      for (const [key,value] of Object.entries(input)) {
        if (['socialLinks','paymentInstructions','cancellationPolicy'].includes(key)) {
          for (const [nested,item] of Object.entries(value)) row.set(key+'.'+nested,item);
        } else row.set(key,value);
      }
      await row.save({session});
      await audit(adminId,'settings.update','Setting',row._id,session);
      result = catalogRecord(row);
    });
    return result;
  }
  return { list, detail, venueDetail, mutate, settings, updateSettings, audit };
}
