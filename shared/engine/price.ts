import type { RateSegment, Validation } from '../schemas/index.ts';
import { CONFIG } from './config.ts';

export type Cents = number | 'unknown';
export type Schedule = { segments: RateSegment[]; dailyMaxCents?: number | undefined };

const checkMinutes = (m: number) => {
  if (!Number.isInteger(m) || m <= 0) throw new RangeError(`minutes must be a positive whole number, got ${m}`);
};

export const garageMinutes = (stay: number, walk: number) => {
  checkMinutes(stay);
  return stay + 2 * walk + CONFIG.exitMinutes;
};

/** Total owed for m minutes in the garage, or unknown past the published table. */
export function base(s: Schedule, m: number): Cents {
  checkMinutes(m);
  let total = 0;
  let prev = 0;
  for (const seg of s.segments) {
    if (seg.kind === 'flat') total = seg.totalCents;
    else total += Math.ceil((Math.min(m, seg.throughMinutes) - prev) / seg.everyMinutes) * seg.addCents;
    if (m <= seg.throughMinutes) return s.dailyMaxCents === undefined ? total : Math.min(total, s.dailyMaxCents);
    prev = seg.throughMinutes;
  }
  return 'unknown';
}

export type Covered = Pick<Validation, 'coveredMinutes' | 'coveredTotalCents' | 'overstay' | 'afterSegments' | 'afterMaxCents'>;

export function validated(s: Schedule | null, v: Covered, m: number): Cents {
  checkMinutes(m);
  if (m <= v.coveredMinutes) return v.coveredTotalCents;
  if (v.overstay === 'own_schedule') {
    const extra = base({ segments: v.afterSegments ?? [], dailyMaxCents: undefined }, m - v.coveredMinutes);
    if (extra === 'unknown') return extra;
    return Math.min(v.coveredTotalCents + extra, v.afterMaxCents ?? Number.POSITIVE_INFINITY);
  }
  if (v.overstay === 'unknown' || !s) return 'unknown';
  if (v.overstay === 'void') return base(s, m);
  if (v.overstay === 'excess_restart') {
    const extra = base(s, m - v.coveredMinutes);
    return extra === 'unknown' ? extra : v.coveredTotalCents + extra;
  }
  const full = base(s, m);
  const covered = base(s, v.coveredMinutes);
  return full === 'unknown' || covered === 'unknown' ? 'unknown' : v.coveredTotalCents + full - covered;
}

export type PriceAt = (minutes: number) => Cents;
export type Change = { minute: number; from: number; to: Cents };

/** The last minute, at or after m, before the price ends or rises. */
export function nextRise(priceAt: PriceAt, m: number, horizon = 2880): Change | null {
  const from = priceAt(m);
  if (from === 'unknown') return null;
  for (let t = m; t < horizon; t++) {
    const to = priceAt(t + 1);
    if (to === 'unknown' || to > from) return { minute: t, from, to };
  }
  return null;
}

/** The longest stay that still has a published price, with that price. */
export function longestPriced(priceAt: PriceAt, below: number): { minutes: number; cents: number } | null {
  for (let t = below - 1; t > 0; t--) {
    const cents = priceAt(t);
    if (cents !== 'unknown') return { minutes: t, cents };
  }
  return null;
}

/** A shorter stay close to m that avoids a jump in price. Ordinary steps do not count. */
export function nearMiss(priceAt: PriceAt, m: number): { minutes: number; cents: number } | null {
  const now = priceAt(m);
  if (now === 'unknown') return null;
  for (let t = m - 1; t > 0 && t >= m - CONFIG.nearMiss.withinMinutes; t--) {
    const cents = priceAt(t);
    const next = priceAt(t + 1);
    if (cents !== 'unknown' && next !== 'unknown' && next - cents >= CONFIG.nearMiss.minJumpCents && now > cents) return { minutes: t, cents };
  }
  return null;
}
