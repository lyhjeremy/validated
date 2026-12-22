import { z } from 'zod';

const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'use lower-case letters, digits and hyphens');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use 24-hour HH:MM');
const date = z.iso.date();
const cents = z.int().min(0);
const minutes = z.int().positive();
export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const days = z.array(z.enum(DAYS)).min(1);
const evidenceIds = z.array(id).min(1, 'every rule needs evidence');
const lat = z.number().min(33).max(35);
const lng = z.number().min(-119.2).max(-117.5);

export const Area = z.strictObject({
  id, name: z.string(), city: z.string(),
  center: z.strictObject({ lat, lng }),
  bounds: z.strictObject({ south: lat, west: lng, north: lat, east: lng }),
});

export const Destination = z.strictObject({
  id, name: z.string(),
  // "group" stands for "any shop here", when a garage takes validation from most of its shops.
  kind: z.enum(['place', 'merchant', 'group']),
  aliases: z.array(z.string()).default([]),
  parentId: id.optional(),
  // A driver doing one of these at the parent place counts as visiting this merchant or group.
  activities: z.array(z.string()).default([]),
  lat, lng,
});

export const Facility = z.strictObject({
  id, areaId: id, name: z.string(),
  kind: z.enum(['garage', 'lot', 'street']),
  entrances: z.array(z.strictObject({ name: z.string(), lat, lng, address: z.string() })).min(1),
  access: z.enum(['public', 'customers_only', 'permit_only', 'unknown']),
  customerOf: z.array(id).default([]),
  serves: z.array(id).min(1),
  walkMinutes: z.record(id, z.int().min(0)).default({}),
  grayArea: z.boolean().default(false),
});

export const RateSegment = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('flat'), throughMinutes: minutes, totalCents: cents }),
  z.strictObject({ kind: z.literal('increment'), everyMinutes: minutes, addCents: cents, throughMinutes: minutes }),
]);

// Rows that answer the same question with different values share a claimKey. Only one is published.
const claim = { claimKey: id.optional(), evidenceIds };

export const Rate = z.strictObject({
  id, facilityId: id, days, startTime: clock.optional(), endTime: clock.optional(),
  segments: z.array(RateSegment).min(1), dailyMaxCents: cents.optional(), ...claim,
}).superRefine((r, ctx) => {
  let prev = 0;
  r.segments.forEach((s, i) => {
    if (s.throughMinutes <= prev) ctx.addIssue({ code: 'custom', path: ['segments', i, 'throughMinutes'], message: `must be later than ${prev}, where the previous segment ends` });
    prev = s.throughMinutes;
  });
  if ((r.startTime === undefined) !== (r.endTime === undefined)) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'startTime and endTime go together' });
});

export const Validation = z.strictObject({
  id, facilityId: id, merchantId: id,
  requirement: z.strictObject({ kind: z.enum(['ticket', 'purchase', 'none', 'other']), minSpendCents: cents.optional(), note: z.string().optional() }),
  coveredMinutes: minutes, coveredTotalCents: cents,
  overstay: z.enum(['void', 'excess_difference', 'excess_restart', 'own_schedule', 'unknown']),
  // For own_schedule: the prices added after the covered time, counted from its end.
  afterSegments: z.array(RateSegment).min(1).optional(), afterMaxCents: cents.optional(),
  // Set when the validation is only honored for entry on these days and hours.
  days: days.optional(), startTime: clock.optional(), endTime: clock.optional(),
  stackable: z.literal(false), howTo: z.string().optional(), ...claim,
}).superRefine((v, ctx) => {
  if ((v.overstay === 'own_schedule') !== (v.afterSegments !== undefined)) ctx.addIssue({ code: 'custom', path: ['afterSegments'], message: 'required for own_schedule, and only for it' });
  if ((v.startTime === undefined) !== (v.endTime === undefined)) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'startTime and endTime go together' });
});

export const Limit = z.strictObject({
  id, facilityId: id, kind: z.enum(['time_limit', 'no_parking', 'sweeping', 'permit', 'tow_away']),
  days, weeksOfMonth: z.array(z.int().min(1).max(5)).optional(),
  startTime: clock.optional(), endTime: clock.optional(), maxMinutes: minutes.optional(), ...claim,
}).superRefine((l, ctx) => {
  if ((l.kind === 'time_limit') !== (l.maxMinutes !== undefined)) ctx.addIssue({ code: 'custom', path: ['maxMinutes'], message: 'required for time_limit, and only for time_limit' });
  if ((l.startTime === undefined) !== (l.endTime === undefined)) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'startTime and endTime go together' });
});

export const Evidence = z.strictObject({
  id, sourceType: z.enum(['official', 'press', 'directory', 'forum', 'owner']),
  title: z.string(), url: z.url().optional(), observedOn: date, checkedOn: date,
  supports: z.boolean(), summary: z.string(),
  // The source shows no date of its own. It counts as one half-life older than when it was seen.
  undated: z.boolean().optional(),
  // Copies of one original share an originId and count once.
  originId: id.optional(),
}).superRefine((e, ctx) => {
  if (e.sourceType !== 'owner' && !e.url) ctx.addIssue({ code: 'custom', path: ['url'], message: 'required unless the source is the owner' });
  if (e.observedOn > e.checkedOn) ctx.addIssue({ code: 'custom', path: ['observedOn'], message: 'cannot be after checkedOn' });
});

export const RulesFile = z.strictObject({
  rates: z.array(Rate).default([]), validations: z.array(Validation).default([]), limits: z.array(Limit).default([]),
});

export type Area = z.infer<typeof Area>;
export type Destination = z.infer<typeof Destination>;
export type Facility = z.infer<typeof Facility>;
export type RateSegment = z.infer<typeof RateSegment>;
export type Rate = z.infer<typeof Rate>;
export type Validation = z.infer<typeof Validation>;
export type Limit = z.infer<typeof Limit>;
export type Evidence = z.infer<typeof Evidence>;
export type AreaData = { area: Area; destinations: Destination[]; facilities: Facility[]; rates: Rate[]; validations: Validation[]; limits: Limit[]; evidence: Evidence[] };

/** One block of city meters, written by scripts/city-data. The city publishes rate and time limit, not hours. */
export const Meter = z.strictObject({ id, block: z.string(), lat, lng, centsPerHour: cents, limitMinutes: minutes, spaces: z.int().positive(), serves: z.array(id).min(1) });
export const MeterFile = z.strictObject({ source: z.url(), checkedOn: date, meters: z.array(Meter) });
export type Meter = z.infer<typeof Meter>;
export type MeterFile = z.infer<typeof MeterFile>;
