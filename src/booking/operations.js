import { z } from 'zod';
import { BookingError, HOUR, local, slotStarts } from './rules.js';

export async function expirePendingHold(Booking, SlotClaim, tenantId, bookingId, now, session) {
  const result = await Booking.updateOne(
    { _id: bookingId, tenantId, status: 'pending', expiresAt: { $lte: now } },
    { $set: { status: 'expired' }, $unset: { expiresAt: 1 } }, { session }
  );
  if (result.modifiedCount) await SlotClaim.deleteMany({ tenantId, bookingId }, { session });
}

export function calendarRange(from, until) {
  const start = new Date(from), end = new Date(until);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || end - start > 8 * 24 * HOUR)
    throw new BookingError(400, 'Choose a calendar range of up to eight days.');
  return { start, end };
}

export function createOperationsService(conn, { Booking, SlotClaim, Customer, TimeBlock }, { Space, Venue }, clock = () => new Date()) {
  return {
    async calendar(tenantId, input) {
      const { start, end } = calendarRange(input.from, input.until);
      const q = { tenantId, ...(input.spaceId ? { spaceId: input.spaceId } : {}), startUtc: { $lt: end }, endUtc: { $gt: start } };
      const now = clock();
      const [bookings, closures] = await Promise.all([
        Booking.find(q).select('reference customerName customerId spaceId venueId startUtc endUtc status expiresAt createdVia')
          .sort({ startUtc: 1, _id: 1 }).limit(501).lean(),
        TimeBlock.find({ ...q, cancelledAt: { $exists: false } }).select('spaceId venueId startUtc endUtc reason')
          .sort({ startUtc: 1, _id: 1 }).limit(501).lean()
      ]);
      return { bookings: bookings.slice(0, 500).map(({ expiresAt, ...b }) => ({
        ...b, status: b.status === 'pending' && expiresAt <= now ? 'expired' : b.status
      })), closures: closures.slice(0, 500), truncated: bookings.length > 500 || closures.length > 500 };
    },
    async customers(tenantId, query) {
      const filter = { tenantId };
      if (query.after) filter._id = { $gt: query.after };
      if (query.q) {
        const term = query.q.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
        filter.$or = [{ name: { $regex: term, $options: 'i' } }, { phone: { $regex: term } }];
      }
      const rows = await Customer.find(filter).select('name phone email createdAt').sort({ _id: 1 }).limit(query.limit + 1).lean();
      return { customers: rows.slice(0, query.limit), next: rows.length > query.limit ? String(rows[query.limit - 1]._id) : null };
    },
    async createClosure(actor, input) {
      const tenantId = actor.tenantId;
      try {
        return await conn.transaction(async session => {
          const now = clock(), start = new Date(input.startUtc), starts = slotStarts(start, input.hours);
          const space = await Space.findOne({ _id: input.spaceId, tenantId, active: true }).session(session).lean();
          if (!space) throw new BookingError(404, 'Space not found.');
          const venue = await Venue.findOne({ _id: space.venueId, tenantId, active: true }).session(session).lean();
          if (!venue) throw new BookingError(404, 'Venue not found.');
          if (+start < +now || +start >= +now + 120 * 24 * HOUR || starts.some(at => {
            const v = local(at, venue.timezone);
            return v.minute !== 0 || v.second !== 0 || at.getMilliseconds() !== 0;
          })) throw new BookingError(400, 'Choose future whole-hour slots in the venue timezone.');
          const lock = await Space.updateOne(
            { _id: space._id, tenantId, active: true, scheduleVersion: space.scheduleVersion },
            { $inc: { scheduleVersion: 1 } }, { session }
          );
          if (!lock.modifiedCount) throw new BookingError(409, 'Schedule changed. Please retry.');
          const expired = await SlotClaim.find({
            tenantId, spaceId: space._id, bookingId: { $exists: true }, slotStartUtc: { $in: starts }, expiresAt: { $lte: now }
          }).select('bookingId').session(session).lean();
          for (const id of new Set(expired.map(row => String(row.bookingId)))) {
            await expirePendingHold(Booking, SlotClaim, tenantId, id, now, session);
          }
          const [row] = await TimeBlock.create([{
            tenantId, spaceId: space._id, venueId: venue._id, createdBy: actor.id,
            startUtc: start, endUtc: new Date(+start + input.hours * HOUR), reason: input.reason
          }], { session });
          await SlotClaim.insertMany(starts.map(slotStartUtc => ({
            tenantId, spaceId: space._id, timeBlockId: row._id, slotStartUtc
          })), { session });
          return { id: String(row._id), spaceId: input.spaceId, startUtc: row.startUtc, endUtc: row.endUtc, reason: row.reason };
        });
      } catch (error) {
        if (error.code === 11000) throw new BookingError(409, 'Closure overlaps an existing booking or closure.');
        throw error;
      }
    },
    async cancelClosure(actor, id) {
      const tenantId = actor.tenantId;
      return conn.transaction(async session => {
        const patched = await TimeBlock.updateOne(
          { _id: id, tenantId, cancelledAt: { $exists: false }, endUtc: { $gt: clock() } },
          { $set: { cancelledAt: clock(), cancelledBy: actor.id } }, { session }
        );
        if (!patched.modifiedCount) throw new BookingError(404, 'Active closure not found.');
        await SlotClaim.deleteMany({ tenantId, timeBlockId: id }, { session });
      });
    },
    async sweepExpired() {
      const now = clock();
      const rows = await Booking.find({ status: 'pending', expiresAt: { $lte: now } })
        .select('tenantId').sort({ expiresAt: 1 }).limit(50).lean();
      for (const row of rows) {
        await conn.transaction(session => expirePendingHold(Booking, SlotClaim, row.tenantId, row._id, now, session));
      }
      return rows.length;
    }
  };
}

const id = z.string().regex(/^[a-f0-9]{24}$/i);
const iso = z.iso.datetime();
const rangeSchema = z.object({ from: iso, until: iso, spaceId: id.optional() }).strict();
const customerSchema = z.object({
  q: z.string().trim().min(2).max(80).optional(), after: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30)
}).strict();
const closureSchema = z.object({
  spaceId: id, startUtc: iso, hours: z.number().int().min(1).max(12),
  reason: z.string().trim().min(1).max(200)
}).strict();
function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new BookingError(400, 'Invalid input.');
  return result.data;
}

export function installOperationsRoutes(router, { need, role }, operations) {
  const owner = [need, role('owner')];
  function route(fn) {
    return async (req, res) => {
      try { await fn(req, res); }
      catch (error) {
        if (error instanceof BookingError) return res.status(error.status).json({ message: error.message });
        throw error;
      }
    };
  }
  router.get('/workspace/calendar', ...owner, route(async (req, res) => {
    res.json(await operations.calendar(req.actor.tenantId, parse(rangeSchema, req.query)));
  }));
  router.get('/workspace/customers', ...owner, route(async (req, res) => {
    res.json(await operations.customers(req.actor.tenantId, parse(customerSchema, req.query)));
  }));
  router.post('/workspace/closures', ...owner, route(async (req, res) => {
    res.status(201).json({ closure: await operations.createClosure(req.actor, parse(closureSchema, req.body)) });
  }));
  router.delete('/workspace/closures/:closureId', ...owner, route(async (req, res) => {
    await operations.cancelClosure(req.actor, parse(id, req.params.closureId));
    res.status(204).end();
  }));
}
