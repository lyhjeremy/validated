import type { Rate, Validation } from '../schemas/index.ts';
import { CONFIG } from './config.ts';
import { base, type Cents, nextRise, type PriceAt, validated } from './price.ts';
import { addMinutes, fromLocal, localDay, minutesBetween, toLocal } from './time.ts';

export type Parked = { entry: Date; now: Date; walkMinutes: number; rate: Rate | null; validation: Validation | null; ticketValidated: boolean; limitMinutes?: number };
export type ParkedStatus = {
  state: 'plenty' | 'soon' | 'walk' | 'over' | 'no_limit';
  leaveBy: Date | null; startWalkingBy: Date | null; minutesLeft: number | null; minutesParked: number; priceNow: Cents;
};

export function parkedStatus(p: Parked): ParkedStatus {
  const parked = Math.floor(minutesBetween(p.entry, p.now));
  if (parked < 0) throw new RangeError('entry time is in the future');
  const v = p.ticketValidated ? p.validation : null;
  const priceAt: PriceAt = (t) => (v ? validated(p.rate, v, t) : p.rate ? base(p.rate, t) : 'unknown');
  const rise = nextRise(priceAt, 1);
  const ends = Math.min(rise?.minute ?? Number.POSITIVE_INFINITY, p.limitMinutes ?? Number.POSITIVE_INFINITY);
  const priceNow = priceAt(Math.max(1, parked));
  if (!Number.isFinite(ends)) return { state: 'no_limit', leaveBy: null, startWalkingBy: null, minutesLeft: null, minutesParked: parked, priceNow };
  const leaveBy = addMinutes(p.entry, ends);
  const startWalkingBy = addMinutes(leaveBy, -(p.walkMinutes + CONFIG.parkedExitMinutes));
  const left = minutesBetween(p.now, leaveBy);
  const state = left < 0 ? 'over' : p.now >= startWalkingBy ? 'walk' : left <= 30 ? 'soon' : 'plenty';
  return { state, leaveBy, startWalkingBy, minutesLeft: Math.max(0, Math.floor(left)), minutesParked: parked, priceNow };
}

/** The entry time typed from the ticket, as "HH:MM". A time over 12 hours ahead means yesterday; any other future time is refused. */
export function entryFromClock(clock: string, now: Date): Date | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (!m) return null;
  const today = toLocal(now);
  const at = fromLocal({ ...today, hour: Number(m[1]), minute: Number(m[2]) });
  if (at <= now) return at;
  if (minutesBetween(now, at) <= 720) return null;
  return fromLocal({ ...localDay(now, -1), hour: Number(m[1]), minute: Number(m[2]) });
}
