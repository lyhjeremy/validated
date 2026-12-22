import type { Destination, Facility, Limit, Rate, Validation } from '../schemas/index.ts';
import { CONFIG } from './config.ts';
import { type Label, lowest } from './confidence.ts';
import { base, type Cents, garageMinutes, longestPriced, nearMiss, nextRise, type PriceAt, validated } from './price.ts';
import { addMinutes, legality, rateAt, windows } from './time.ts';

export type Published<T> = { rule: T; label: Label; lastConfirmed: string };
export type Rules = { facilities: Facility[]; destinations: Destination[]; rates: Published<Rate>[]; validations: Published<Validation>[]; limits: Published<Limit>[] };
export type Trip = { destinationId: string; stayMinutes: number; entry: Date; activity?: string; visiting?: string[]; willSpend?: boolean; maxWalkMinutes?: number; risk?: 'low' | 'medium' | 'high' };

export type Option = {
  facilityId: string; validationId: string | null; merchantId: string | null;
  walkMinutes: number; garageMinutes: number; cents: number;
  /** The validation makes this stay cheaper than not validating. */
  saves: boolean;
  /** A purchase the driver did not mention. */
  extraSpendCents: number; requiredSpendCents: number;
  label: Label; lastConfirmed: string; leaveBy: Date | null; trap: boolean;
  nearMiss: { cents: number; exitBy: Date; backAtCarBy: Date } | null;
  score: number; reason: string; ruleIds: string[];
};
export type Shorter = { facilityId: string; validationId: string | null; minutes: number; cents: number; leaveBy: Date };
export type Gray = { facilityId: string; maxMinutes: number; leaveBy: Date; lastConfirmed: string };
export type Removed = 'too_far' | 'not_allowed' | 'no_price' | 'needs_purchase' | 'customers_only';
export type Answer = { pick: Option | null; backups: Option[]; shorter: Shorter[]; gray: Gray[]; removed: Partial<Record<Removed, number>> };

export function walkMinutes(f: Facility, d: Destination): number {
  const known = f.walkMinutes[d.id];
  if (known !== undefined) return known;
  const rad = Math.PI / 180;
  const meters = Math.min(...f.entrances.map((e) => {
    const h = Math.sin(((e.lat - d.lat) * rad) / 2) ** 2 + Math.cos(e.lat * rad) * Math.cos(d.lat * rad) * Math.sin(((e.lng - d.lng) * rad) / 2) ** 2;
    return 12_742_000 * Math.asin(Math.sqrt(h));
  }));
  return Math.ceil((meters * CONFIG.walk.detour) / CONFIG.walk.metersPerMinute);
}

const honored = (v: Validation, entry: Date) =>
  v.days === undefined || windows({ days: v.days, startTime: v.startTime, endTime: v.endTime }, addMinutes(entry, -1440), addMinutes(entry, 1440)).some((w) => w.start <= entry && entry < w.end);

export function isVisiting(m: Destination, trip: Trip): boolean {
  if (m.id === trip.destinationId || trip.visiting?.includes(m.id)) return true;
  return m.parentId === trip.destinationId && trip.activity !== undefined && m.activities.includes(trip.activity);
}

const usd = (c: number) => (c % 100 ? `$${(c / 100).toFixed(2)}` : `$${c / 100}`);

export function answer(rules: Rules, trip: Trip): Answer {
  const R = CONFIG.rank;
  const dest = rules.destinations.find((d) => d.id === trip.destinationId);
  if (!dest) throw new Error(`unknown destination ${trip.destinationId}`);
  const byId = new Map(rules.destinations.map((d) => [d.id, d]));
  const options: Option[] = [];
  const shorter: Shorter[] = [];
  const gray: Gray[] = [];
  const removed: Answer['removed'] = {};
  const drop = (why: Removed) => { removed[why] = (removed[why] ?? 0) + 1; };
  const targets = new Set([dest.id, dest.parentId]);

  for (const f of rules.facilities) {
    if (!f.serves.some((s) => targets.has(s))) continue;
    const walk = walkMinutes(f, dest);
    const m = garageMinutes(trip.stayMinutes, walk);
    if (walk > (trip.maxWalkMinutes ?? 5)) { drop('too_far'); continue; }
    if (f.access === 'permit_only' || f.access === 'unknown') { drop('not_allowed'); continue; }
    const customer = f.customerOf.some((id) => id === trip.destinationId || trip.visiting?.includes(id));
    const limits = rules.limits.filter((l) => l.rule.facilityId === f.id);
    const law = legality(limits.map((l) => l.rule), trip.entry, m);

    if (f.grayArea && !customer) {
      const max = Math.min(...limits.flatMap((l) => l.rule.maxMinutes ?? []));
      if (law.legal && m <= max) gray.push({ facilityId: f.id, maxMinutes: max, leaveBy: addMinutes(trip.entry, max), lastConfirmed: limits.map((l) => l.lastConfirmed).sort()[0] ?? '' });
      continue;
    }
    if (f.access === 'customers_only' && !customer) { drop('customers_only'); continue; }
    if (!law.legal) { drop('not_allowed'); continue; }

    const current = rateAt(rules.rates.filter((r) => r.rule.facilityId === f.id).map((r) => r.rule), trip.entry);
    const rate = rules.rates.find((r) => r.rule === current) ?? null;
    const consider = (v: Published<Validation> | null) => {
      const merchant = v ? byId.get(v.rule.merchantId) : undefined;
      if (v && !merchant) return;
      let extra = 0;
      if (v && merchant && !isVisiting(merchant, trip)) {
        const need = v.rule.requirement;
        if (need.kind === 'ticket' || need.kind === 'other' || (need.kind === 'purchase' && need.minSpendCents === undefined)) return;
        if (need.kind === 'purchase') {
          if (trip.willSpend === false) { drop('needs_purchase'); return; }
          extra = need.minSpendCents ?? 0;
        }
      }
      const priceAt: PriceAt = (t): Cents => (v ? validated(rate?.rule ?? null, v.rule, t) : rate ? base(rate.rule, t) : 'unknown');
      const cents = priceAt(m);
      if (cents === 'unknown') {
        drop('no_price');
        const s = longestPriced(priceAt, m);
        if (s) shorter.push({ facilityId: f.id, validationId: v?.rule.id ?? null, ...s, leaveBy: addMinutes(trip.entry, s.minutes) });
        return;
      }
      const plain: Cents = v && rate ? base(rate.rule, m) : 'unknown';
      const rise = nextRise(priceAt, m);
      const priceEnd = rise ? addMinutes(trip.entry, rise.minute) : null;
      const byLaw = law.leaveBy !== null && (!priceEnd || law.leaveBy < priceEnd);
      const leaveBy = byLaw ? law.leaveBy : priceEnd;
      const trap = byLaw || (rise !== null && (rise.to === 'unknown' || rise.to - rise.from >= R.trapJumpCents || rise.minute === v?.rule.coveredMinutes));
      // Past the covered time the base rate matters too, so its label counts.
      const usesRate = rate !== null && (!v || m > v.rule.coveredMinutes);
      const used = [...(v ? [v] : []), ...(usesRate ? [rate] : []), ...limits];
      const label = lowest(used.map((u) => u.label));
      const near = nearMiss(priceAt, m);
      const tight = trap && leaveBy !== null && (leaveBy.getTime() - addMinutes(trip.entry, m).getTime()) / 60_000 <= R.tightExitMinutes;
      options.push({
        facilityId: f.id, validationId: v?.rule.id ?? null, merchantId: v?.rule.merchantId ?? null, walkMinutes: walk, garageMinutes: m, cents,
        saves: v !== null && (plain === 'unknown' || cents < plain), extraSpendCents: extra, requiredSpendCents: v?.rule.requirement.minSpendCents ?? 0, label, lastConfirmed: used.map((u) => u.lastConfirmed).sort()[0] ?? '',
        leaveBy, trap,
        nearMiss: near && { cents: near.cents, exitBy: addMinutes(trip.entry, near.minutes), backAtCarBy: addMinutes(trip.entry, near.minutes - CONFIG.exitMinutes) },
        score: cents + extra + walk * R.centsPerWalkMinute + R.confidencePenalty[label] * R.riskFactor[trip.risk ?? 'low'] + (tight ? R.tightExitPenalty : 0),
        reason: '', ruleIds: used.map((u) => u.rule.id),
      });
    };
    consider(null);
    for (const v of rules.validations) if (v.rule.facilityId === f.id && honored(v.rule, trip.entry)) consider(v);
  }

  const conf = { high: 0, medium: 1, low: 2 };
  options.sort((a, b) => a.score - b.score || conf[a.label] - conf[b.label] || a.walkMinutes - b.walkMinutes || Number(!a.nearMiss) - Number(!b.nearMiss) || (a.validationId ?? '').localeCompare(b.validationId ?? ''));
  // One row per garage and merchant: tiers of the same validation are not separate choices.
  const seen = new Set<string>();
  const ranked = options.filter((o) => {
    const key = `${o.facilityId}|${o.merchantId}`;
    return !seen.has(key) && seen.add(key);
  });
  const pick = ranked[0] ?? null;
  // A lost validation costs the same as none, so it adds nothing as a backup to that row.
  let rest = ranked.slice(1).filter((o) => !(pick && o.facilityId === pick.facilityId && o.cents === pick.cents && o.extraSpendCents >= pick.extraSpendCents));
  if (pick && pick.extraSpendCents > 0) {
    const plain = rest.find((o) => o.extraSpendCents === 0);
    if (plain) rest = [plain, ...rest.filter((o) => o !== plain)];
  }
  const backups = rest.slice(0, 2);
  const compare = (a: Option, b: Option) => {
    const money = b.cents + b.extraSpendCents - a.cents - a.extraSpendCents;
    const walk = b.walkMinutes - a.walkMinutes;
    const walkText = walk ? `a ${Math.abs(walk)}-minute ${walk > 0 ? 'shorter' : 'longer'} walk` : '';
    if (money) {
      const text = `${usd(Math.abs(money))} ${money > 0 ? 'cheaper' : 'more'} in total`;
      return walkText ? `${text}, with ${walkText}` : text;
    }
    if (walkText) return `Same cost, with ${walkText}`;
    return conf[a.label] < conf[b.label] ? 'Same cost, and better confirmed' : 'Same cost and walk';
  };
  if (pick) {
    pick.reason = backups[0] ? compare(pick, backups[0]) : 'The only option with a published price for this stay';
    for (const b of backups) b.reason = b.extraSpendCents < pick.extraSpendCents ? `No purchase needed. ${compare(b, pick)}` : compare(b, pick);
  }
  // Tiers of one validation: keep the longest priced stay of each.
  const merchantOf = new Map(rules.validations.map((v) => [v.rule.id, v.rule.merchantId]));
  const longest = new Map<string, Shorter>();
  for (const s of shorter.sort((a, b) => b.minutes - a.minutes || a.cents - b.cents)) {
    const key = `${s.facilityId}|${s.validationId && merchantOf.get(s.validationId)}`;
    if (!longest.has(key)) longest.set(key, s);
  }
  return { pick, backups, shorter: [...longest.values()].sort((a, b) => a.cents - b.cents || b.minutes - a.minutes), gray, removed };
}
