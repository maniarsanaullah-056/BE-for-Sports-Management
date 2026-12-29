import { z } from 'zod';
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i).transform(s => s.toLowerCase());
export const slugSchema = z.string().trim().toLowerCase().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const name = z.string().trim().min(1).max(120);
const description = z.string().trim().max(4000);
const text = max => z.string().trim().max(max);
const url = z.string().trim().max(2048).refine(value => {
  if (!value) return true;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}, 'Use an HTTP(S) URL.');
const money = z.number().int().min(0).max(100000000);
const percent = z.number().min(0).max(100).refine(v => Math.abs(v * 100 - Math.round(v * 100)) < 1e-8, 'Use up to two decimal places.');
const time = max => z.number().int().min(0).max(max).multipleOf(30);
const hours = z.object({ openMin: time(1410), closeMin: time(1800).min(30), closed: z.boolean() }).strict().refine(
  d => d.closed || d.closeMin > d.openMin, { path: ['closeMin'], message: 'Closing time must be after opening time.' });
const days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const weeklyHours = z.object(Object.fromEntries(days.map(d => [d,hours]))).strict();
const rates = z.array(z.object({ sportId: objectId, hourlyRate: money }).strict()).min(1).max(50)
  .refine(items => new Set(items.map(i=>i.sportId)).size === items.length, 'Each sport can only have one hourly rate.');
const basic = z.object({ name, slug: slugSchema, description: description.optional(), image: url.optional(), isActive: z.boolean().optional() }).strict();
const venue = z.object({
  name, slug: slugSchema, description: description.optional(), area: name, address: z.string().trim().min(1).max(500),
  mapUrl: url.optional(), images: z.array(url.refine(Boolean,'Image URL is required.')).max(20).optional(),
  amenities: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  capacity: z.number().int().min(1).max(10000), sports: rates, weeklyHours, isActive: z.boolean().optional(),
}).strict();
const equipment = z.object({ venueId: objectId, sportId: objectId, name, rentPrice: money,
  stock: z.number().int().min(0).max(100000), isActive: z.boolean().optional() }).strict();
const nonempty = shape => shape.partial().refine(v => Object.keys(v).length > 0, 'Provide at least one field.');
export const catalogSchemas = {
  sports: { create: basic, update: nonempty(basic) },
  services: { create: basic, update: nonempty(basic) },
  venues: { create: venue, update: nonempty(venue) },
  equipment: { create: equipment, update: nonempty(equipment) },
};
const social = z.object({ facebook: url, instagram: url, whatsapp: url, website: url }).strict().partial();
const payment = z.object({ cash: text(1000), bank_transfer: text(1000), jazzcash: text(1000), easypaisa: text(1000) }).strict().partial();
const cancel = z.object({ freeBeforeHours: z.number().int().min(0).max(720), lateAdvancePercent: percent }).strict().partial();
export const settingsUpdate = nonempty(z.object({
  businessName: name, phone: text(50), email: z.union([z.literal(''),z.string().trim().email().max(254)]),
  address: text(500), socialLinks: social, salesTaxPercent: percent, advancePercent: percent,
  cancellationPolicy: cancel, paymentInstructions: payment, pendingExpiryHours: z.number().int().min(1).max(168),
}).strict());
export const idParams = z.object({ id: objectId }).strict();
export const slugParams = z.object({ slug: slugSchema }).strict();
const intQuery = (min,max,fallback) => z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max)).prefault(String(fallback));
const list = z.object({
  page: intQuery(1,100000,1), limit: intQuery(1,100,20), search: text(120).optional(),
  sort: z.enum(['name','-name','createdAt','-createdAt','updatedAt','-updatedAt']).default('-createdAt'),
});
const boolQuery = z.enum(['true','false']).transform(v=>v==='true');
export const publicLists = {
  sports: list.strict(), services: list.strict(),
  venues: list.extend({ sportId: objectId.optional(), area: name.optional() }).strict(),
};
export const adminLists = {
  sports: list.extend({ isActive: boolQuery.optional() }).strict(),
  services: list.extend({ isActive: boolQuery.optional() }).strict(),
  venues: list.extend({ isActive: boolQuery.optional(), sportId: objectId.optional(), area: name.optional() }).strict(),
  equipment: list.extend({ isActive: boolQuery.optional(), venueId: objectId.optional(), sportId: objectId.optional() }).strict(),
};
