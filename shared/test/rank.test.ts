import { describe, expect, it } from 'vitest';
import { answer, fromLocal, type Label, type Rules, type Trip } from '../engine/index.ts';
import { DAYS, Destination, Facility, Rate, Validation, Limit } from '../schemas/index.ts';

const at = { lat: 34.05, lng: -118.4 };
const pub = <T>(rule: T, label: Label = 'medium') => ({ rule, label, lastConfirmed: '2026-12-21' });
const D = (id: string, x = {}) => Destination.parse({ id, name: id, kind: 'place', ...at, ...x });
const F = (id: string, x = {}) => Facility.parse({ id, areaId: 'a', name: id, kind: 'garage', entrances: [{ name: 'n', address: 'x', ...at }], access: 'public', serves: ['mall'], walkMinutes: { mall: 3 }, ...x });
const V = (id: string, merchantId: string, x = {}) => Validation.parse({ id, facilityId: 'g', merchantId, requirement: { kind: 'ticket' }, coveredMinutes: 180, coveredTotalCents: 0, overstay: 'void', stackable: false, evidenceIds: ['e'], ...x });
const entry = fromLocal({ year: 2026, month: 12, day: 21, hour: 14, minute: 10 });

// The Century City numbers in docs/RESEARCH.md, used here as a fixture.
const cc: Rules = {
  destinations: [D('mall'), D('cinema', { kind: 'merchant', parentId: 'mall', activities: ['movie'] }), D('grocer', { kind: 'merchant', parentId: 'mall', activities: ['groceries'] }), D('ross')],
  facilities: [F('g')],
  rates: [pub(Rate.parse({ id: 'r', facilityId: 'g', days: [...DAYS], dailyMaxCents: 3200, evidenceIds: ['e'], segments: [{ kind: 'flat', throughMinutes: 60, totalCents: 0 }, { kind: 'flat', throughMinutes: 80, totalCents: 400 }, { kind: 'increment', everyMinutes: 20, addCents: 200, throughMinutes: 1440 }] }), 'low')],
  validations: [pub(V('v-cinema', 'cinema')), pub(V('v-grocer', 'grocer', { requirement: { kind: 'purchase', minSpendCents: 1000 } }))],
  limits: [],
};
const ask = (x: Partial<Trip>, rules = cc) => answer(rules, { destinationId: 'mall', stayMinutes: 180, entry, ...x });

describe('requests from docs/TASKS.md', () => {
  it('3-hour movie: $16, Low, and free if out by 5:10', () => {
    const a = ask({ activity: 'movie' });
    expect(a.pick).toMatchObject({ garageMinutes: 191, cents: 1600, label: 'low', merchantId: 'cinema' });
    expect(a.pick?.nearMiss).toEqual({ cents: 0, exitBy: fromLocal({ year: 2026, month: 12, day: 21, hour: 17, minute: 10 }), backAtCarBy: fromLocal({ year: 2026, month: 12, day: 21, hour: 17, minute: 5 }) });
  });
  it('2 h 45 min movie: free', () => { expect(ask({ activity: 'movie', stayMinutes: 165 }).pick).toMatchObject({ garageMinutes: 176, cents: 0, merchantId: 'cinema', trap: true }); });
  it('2 h 30 min shopping: the $10 purchase wins, paying is the first backup', () => {
    const a = ask({ activity: 'shopping', stayMinutes: 150 });
    expect(a.pick).toMatchObject({ cents: 0, extraSpendCents: 1000, merchantId: 'grocer' });
    expect(a.backups[0]).toMatchObject({ cents: 1400, extraSpendCents: 0, validationId: null });
    expect([a.pick, ...a.backups].some((o) => o?.merchantId === 'cinema')).toBe(false);
  });
  it('the same with purchases off: $14', () => { expect(ask({ activity: 'shopping', stayMinutes: 150, willSpend: false }).pick).toMatchObject({ cents: 1400, validationId: null }); });
});

describe('ranking', () => {
  it('counts the walk against a cheaper garage', () => {
    const rules: Rules = { ...cc, validations: [], facilities: [F('g'), F('far', { walkMinutes: { mall: 5 } })], rates: [...cc.rates, pub(Rate.parse({ id: 'r2', facilityId: 'far', days: [...DAYS], evidenceIds: ['e'], segments: [{ kind: 'flat', throughMinutes: 1440, totalCents: 700 }] }), 'high')] };
    const a = ask({ stayMinutes: 150 }, rules);
    expect(a.pick).toMatchObject({ facilityId: 'far', reason: '$7 cheaper in total, with a 2-minute longer walk' });
    expect(ask({ stayMinutes: 150, maxWalkMinutes: 4 }, rules)).toMatchObject({ pick: { facilityId: 'g' }, removed: { too_far: 1 } });
  });
  it('shows an unpriced long stay only as a shorter option', () => {
    const rules: Rules = { ...cc, rates: [], validations: [pub(V('v', 'cinema', { overstay: 'unknown', coveredTotalCents: 400 }))] };
    expect(ask({ activity: 'movie', stayMinutes: 240 }, rules)).toMatchObject({ pick: null, shorter: [{ minutes: 180, cents: 400 }] });
  });
  it('keeps one row for the tiers of one validation', () => {
    const tier = (id: string, m: number, c: number) => pub(V(id, 'cinema', { coveredMinutes: m, coveredTotalCents: c, overstay: 'unknown' }));
    const a = ask({ activity: 'movie', stayMinutes: 60 }, { ...cc, rates: [], validations: [tier('t1', 60, 100), tier('t2', 120, 250), tier('t3', 180, 400)] });
    expect(a.pick).toMatchObject({ validationId: 't2', cents: 250 });
    expect(a.backups).toEqual([]);
  });
});

describe('gray-area lots', () => {
  const lot: Rules = { ...cc, facilities: [F('g'), F('lot', { access: 'customers_only', customerOf: ['ross'], grayArea: true })], limits: [pub(Limit.parse({ id: 'l', facilityId: 'lot', kind: 'time_limit', maxMinutes: 90, days: [...DAYS], evidenceIds: ['e'] }), 'low')] };
  it('is listed apart, never picked', () => {
    const a = ask({ stayMinutes: 60 }, lot);
    expect(a.gray).toMatchObject([{ facilityId: 'lot', maxMinutes: 90 }]);
    expect([a.pick, ...a.backups].some((o) => o?.facilityId === 'lot')).toBe(false);
  });
  it('disappears once the garage time passes the limit', () => {
    expect(ask({ stayMinutes: 79 }, lot).gray).toHaveLength(1);
    expect(ask({ stayMinutes: 80 }, lot).gray).toHaveLength(0);
  });
});
