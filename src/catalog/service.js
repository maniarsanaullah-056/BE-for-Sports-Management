import { discoverVenues } from './discovery.js';
import { HOUR, local } from '../booking/rules.js';

const previewLimit = 20;
const scheduleLimit = 3000;
const publicVenue = 'name address timezone parking photos area facilities';
const publicSpace = 'venueId name type sports minPlayers maxPlayers hourlyRateMinor currency hours';

export class CatalogConflict extends Error {
  constructor(reservations, truncated = false) {
    super('Upcoming reservations or closures conflict with this change. Review them first.');
    this.code = 'CATALOG_SCHEDULE_CONFLICT';
    this.reservations = reservations;
    this.truncated = truncated;
  }
}

export function fitsReservation(patch, timezone, booking) {
  if (!patch.sports.includes(booking.sport) || booking.players < patch.minPlayers ||
      booking.players > patch.maxPlayers) return false;
  for (let ms = +booking.startUtc; ms < +booking.endUtc; ms += HOUR) {
    const part = local(new Date(ms), timezone);
    if (!patch.hours.some(h => h.day === part.day && h.start <= part.hour && part.hour < h.end)) return false;
  }
  return true;
}

const bookingPreview = ({ _id, reference, spaceId, startUtc, endUtc, status }) =>
  ({ id: String(_id), kind: 'booking', reference, spaceId, startUtc, endUtc, status });
const closurePreview = ({ _id, spaceId, startUtc, endUtc }) =>
  ({ id: String(_id), kind: 'closure', spaceId, startUtc, endUtc });

export function createCatalogService({ Venue, Space }, { Business }, { clock = () => new Date() } = {}) {
  const connection = Space.db;
  const venueLock = (tenantId, id, session) =>
    Venue.findOneAndUpdate(
      { _id: id, tenantId, active: true }, { $inc: { scheduleVersion: 1 } }, { new: true, session }
    ).lean();
  const spaceLocks = (tenantId, venueId, session) =>
    Space.updateMany({ tenantId, venueId, active: true }, { $inc: { scheduleVersion: 1 } }, { session });

  function bookings(filter, now, session, limit) {
    return connection.model('Booking').find({
      ...filter, endUtc: { $gt: now },
      $or: [{ status: 'confirmed' }, { status: 'pending', expiresAt: { $gt: now } }]
    }).select('reference spaceId startUtc endUtc status sport players')
      .session(session).sort({ startUtc: 1, _id: 1 }).limit(limit).lean();
  }
  function closures(filter, now, session, limit) {
    const Model = connection.models.TimeBlock;
    if (!Model) return [];
    return Model.find({ ...filter, endUtc: { $gt: now }, cancelledAt: { $exists: false } })
      .select('spaceId startUtc endUtc').session(session).sort({ startUtc: 1, _id: 1 }).limit(limit).lean();
  }
  async function upcoming(filter, now, session) {
    // MongoDB sessions do not support parallel operations inside a transaction.
    const booked = await bookings(filter, now, session, previewLimit + 1);
    const closed = await closures(filter, now, session, previewLimit + 1);
    const rows = [...booked.map(bookingPreview), ...closed.map(closurePreview)]
      .sort((a, b) => +a.startUtc - +b.startUtc);
    return { reservations: rows.slice(0, previewLimit), truncated: rows.length > previewLimit };
  }
  function rejectIfReserved(result) {
    if (result.reservations.length || result.truncated)
      throw new CatalogConflict(result.reservations, result.truncated);
  }
  return {
    listVenues: tenantId => Venue.find({ tenantId }).select('-tenantId -__v -scheduleVersion').sort({ name: 1 }).limit(250).lean(),
    createVenue: (tenantId, input) => Venue.create({ ...input, tenantId }),
    updateVenue: (tenantId, id, patch) => connection.transaction(async session => {
      const venue = await Venue.findOne({ _id: id, tenantId }).session(session).lean();
      if (!venue) return null;
      if (patch.timezone !== venue.timezone && venue.active) {
        await spaceLocks(tenantId, id, session);
        rejectIfReserved(await upcoming({ tenantId, venueId: id }, clock(), session));
      }
      return Venue.findOneAndUpdate(
        { _id: id, tenantId }, { $set: patch, $inc: { scheduleVersion: 1 } }, { new: true, runValidators: true, session }
      ).lean();
    }),
    archiveVenue: (tenantId, id) => connection.transaction(async session => {
      const existing = await Venue.findOne({ _id: id, tenantId }).session(session).lean();
      if (!existing || !existing.active) return existing;
      await spaceLocks(tenantId, id, session);
      rejectIfReserved(await upcoming({ tenantId, venueId: id }, clock(), session));
      return Venue.findOneAndUpdate(
        { _id: id, tenantId }, { $set: { active: false }, $inc: { scheduleVersion: 1 } }, { new: true, session }
      ).lean();
    }),
    async upcomingReservations(tenantId, venueId, spaceId) {
      if (!await Venue.exists({ _id: venueId, tenantId })) return null;
      if (spaceId && !await Space.exists({ _id: spaceId, venueId, tenantId })) return null;
      return upcoming({ tenantId, venueId, ...(spaceId ? { spaceId } : {}) }, clock(), null);
    },
    async listSpaces(tenantId, venueId) {
      if (!await Venue.exists({ _id: venueId, tenantId })) return null;
      return Space.find({ venueId, tenantId }).select('-tenantId -__v').sort({ name: 1 }).limit(250).lean();
    },
    createSpace: (tenantId, venueId, input) => connection.transaction(async session => {
      if (!await venueLock(tenantId, venueId, session)) return null;
      const [created] = await Space.create([{ ...input, tenantId, venueId }], { session });
      return created;
    }),
    updateSpace: (tenantId, venueId, id, patch) => connection.transaction(async session => {
      const venue = await Venue.findOne({ _id: venueId, tenantId, active: true }).session(session).lean();
      if (!venue) return null;
      const current = await Space.findOne({ _id: id, tenantId, venueId }).session(session).lean();
      if (!current) return null;
      const changed = JSON.stringify(current.hours.map(({ day, start, end }) => ({ day, start, end }))) !== JSON.stringify(patch.hours) ||
        JSON.stringify(current.sports) !== JSON.stringify(patch.sports) ||
        current.minPlayers !== patch.minPlayers || current.maxPlayers !== patch.maxPlayers;
      if (changed && current.active) {
        const rows = await bookings({ tenantId, venueId, spaceId: id }, clock(), session, scheduleLimit + 1);
        const conflicts = rows.filter(row => !fitsReservation(patch, venue.timezone, row)).map(bookingPreview);
        if (conflicts.length || rows.length > scheduleLimit) {
          throw new CatalogConflict(conflicts.slice(0, previewLimit), conflicts.length > previewLimit || rows.length > scheduleLimit);
        }
      }
      return Space.findOneAndUpdate(
        { _id: id, tenantId, venueId }, { $set: patch, $inc: { scheduleVersion: 1 } }, { new: true, runValidators: true, session }
      ).lean();
    }),
    archiveSpace: (tenantId, venueId, id) => connection.transaction(async session => {
      const current = await Space.findOne({ _id: id, tenantId, venueId }).session(session).lean();
      if (!current || !current.active) return current;
      rejectIfReserved(await upcoming({ tenantId, venueId, spaceId: id }, clock(), session));
      return Space.findOneAndUpdate(
        { _id: id, tenantId, venueId }, { $set: { active: false }, $inc: { scheduleVersion: 1 } }, { new: true, session }
      ).lean();
    }),
    discovery: query => discoverVenues({ Venue, Space, Business }, query),
    async publicVenues(slug) {
      const business = await Business.findOne({ slug, status: 'active' }).select('name slug').lean();
      if (!business) return null;
      const venues = await Venue.find({ tenantId: business._id, active: true }).select(publicVenue).sort({ name: 1 }).limit(250).lean();
      const spaces = await Space.find({ tenantId: business._id, venueId: { $in: venues.map(v => v._id) }, active: true })
        .select(publicSpace).sort({ name: 1 }).limit(1000).lean();
      return { business: { name: business.name, slug: business.slug },
        venues: venues.map(v => ({ ...v, spaces: spaces.filter(s => String(s.venueId) === String(v._id)) })) };
    }
  };
}
