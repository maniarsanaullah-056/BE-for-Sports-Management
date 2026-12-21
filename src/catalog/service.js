export function createCatalogService({ Venue, Space }, { Business }) {
  const publicVenue = 'name address timezone parking';
  const publicSpace = 'venueId name type sports minPlayers maxPlayers hourlyRateMinor currency hours';
  return {
    listVenues: (tenantId) => Venue.find({ tenantId }).select('-tenantId -__v').sort({ name: 1 }).limit(250).lean(),
    createVenue: (tenantId, input) => Venue.create({ ...input, tenantId }),
    updateVenue: (tenantId, id, patch) => Venue.findOneAndUpdate({ _id: id, tenantId }, { $set: patch }, { new: true, runValidators: true }).lean(),
    archiveVenue: (tenantId, id) => Venue.findOneAndUpdate({ _id: id, tenantId }, { $set: { active: false } }, { new: true }).lean(),
    async listSpaces(tenantId, venueId) {
      if (!await Venue.exists({ _id: venueId, tenantId })) return null;
      return Space.find({ venueId, tenantId }).select('-tenantId -__v').sort({ name: 1 }).limit(250).lean();
    },
    async createSpace(tenantId, venueId, input) {
      if (!await Venue.exists({ _id: venueId, tenantId, active: true })) return null;
      return Space.create({ ...input, tenantId, venueId });
    },
    async updateSpace(tenantId, venueId, id, patch) {
      if (!await Venue.exists({ _id: venueId, tenantId, active: true })) return null;
      return Space.findOneAndUpdate({ _id: id, tenantId, venueId }, { $set: patch, $inc: { scheduleVersion: 1 } }, { new: true, runValidators: true }).lean();
    },
    archiveSpace: (tenantId, venueId, id) => Space.findOneAndUpdate({ _id: id, tenantId, venueId }, { $set: { active: false }, $inc: { scheduleVersion: 1 } }, { new: true }).lean(),
    async publicVenues(slug) {
      const business = await Business.findOne({ slug, status: 'active' }).select('name slug').lean();
      if (!business) return null;
      const venues = await Venue.find({ tenantId: business._id, active: true }).select(publicVenue).sort({ name: 1 }).limit(250).lean();
      const spaces = await Space.find({ tenantId: business._id, venueId: { $in: venues.map(v => v._id) }, active: true }).select(publicSpace).sort({ name: 1 }).limit(1000).lean();
      return { business: { name: business.name, slug: business.slug }, venues: venues.map(v => ({ ...v, spaces: spaces.filter(s => String(s.venueId) === String(v._id)) })) };
    }
  };
}
