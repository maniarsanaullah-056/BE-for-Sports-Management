import { Types } from 'mongoose';

const pageSize = 20;
const spaceLimit = 30;

export function directoryPipeline({ Business, Space }, { q, type, cursor }) {
  const pattern = q?.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
  const match = {
    active: true,
    directoryListed: true,
    ...(cursor ? { _id: { $gt: new Types.ObjectId(cursor) } } : {}),
    ...(pattern ? { $or: ['name', 'address', 'area'].map(key => ({
      [key]: { $regex: pattern, $options: 'i' }
    })) } : {})
  };
  return [
    { $match: match },
    { $sort: { _id: 1 } },
    { $lookup: {
      from: Business.collection.name,
      localField: 'tenantId',
      foreignField: '_id',
      pipeline: [
        { $match: { status: 'active' } }, { $limit: 1 },
        { $project: { _id: 0, slug: 1, name: 1 } }
      ],
      as: 'business'
    } },
    { $unwind: '$business' },
    ...(type ? [
      { $lookup: {
        from: Space.collection.name, localField: '_id', foreignField: 'venueId',
        let: { venueTenant: '$tenantId' },
        pipeline: [
          { $match: { active: true, type, $expr: { $eq: ['$tenantId', '$$venueTenant'] } } },
          { $limit: 1 }, { $project: { _id: 1 } }
        ], as: 'typeMatch'
      } },
      { $match: { 'typeMatch.0': { $exists: true } } }
    ] : []),
    { $lookup: {
      from: Space.collection.name,
      localField: '_id',
      foreignField: 'venueId',
      let: { venueTenant: '$tenantId' },
      pipeline: [
        { $match: { active: true,
          $expr: { $eq: ['$tenantId', '$$venueTenant'] } } },
        { $sort: { _id: 1 } },
        { $limit: spaceLimit },
        { $project: { _id: 0, id: { $toString: '$_id' }, name: 1, type: 1, sports: 1,
          minPlayers: 1, maxPlayers: 1, hourlyRateMinor: 1, currency: 1 } }
      ],
      as: 'spaces'
    } },
    { $match: { 'spaces.0': { $exists: true } } },
    { $limit: pageSize + 1 },
    { $lookup: {
      from: Space.collection.name, localField: '_id', foreignField: 'venueId',
      let: { venueTenant: '$tenantId' },
      pipeline: [
        { $match: { active: true, type: { $in: ['indoor', 'outdoor', 'ground'] },
          $expr: { $eq: ['$tenantId', '$$venueTenant'] } } },
        { $group: { _id: '$type', count: { $sum: 1 } } }
      ], as: 'counts'
    } },
    { $project: {
      _id: 0, id: { $toString: '$_id' },
      businessSlug: '$business.slug', businessName: '$business.name',
      name: 1, address: 1, area: 1, photos: { $ifNull: ['$photos', []] },
      facilities: { $ifNull: ['$facilities', []] },
      'parking.status': 1, 'parking.paid': 1, 'parking.cars': 1, 'parking.bikes': 1,
      'parking.notes': 1, 'parking.entrance': 1, 'parking.restrictions': 1,
      'parking.feeMinor': 1, 'parking.feeCurrency': 1,
      spaceCounts: { $mergeObjects: [{ indoor: 0, outdoor: 0, ground: 0 }, { $arrayToObject: {
        $map: { input: '$counts', as: 'item', in: { k: '$$item._id', v: '$$item.count' } }
      } }] },
      spaces: 1
    } }
  ];
}

export async function discoverVenues(models, query) {
  const results = await models.Venue.aggregate(directoryPipeline(models, query)).option({ maxTimeMS: 4000 });
  return {
    venues: results.slice(0, pageSize),
    nextCursor: results.length > pageSize ? results[pageSize - 1].id : null
  };
}
