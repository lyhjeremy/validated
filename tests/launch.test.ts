import { describe, expect, it } from 'vitest';
import { loadData } from '../scripts/load-data.ts';
import { answer, fromLocal, publishAreas, type Trip } from '../shared/engine/index.ts';
import { garageMinutes } from '../shared/engine/price.ts';

// The checks under "Starting data" in docs/TASKS.md, run on data/areas. The date is fixed so aging cannot move them.
const { areas, problems } = loadData('data/areas');
const { rules, held } = publishAreas(areas, '2026-12-21');
const at = (hour: number, day = 21) => fromLocal({ year: 2026, month: 12, day, hour, minute: 10 });
const ask = (destinationId: string, stayMinutes: number, x: Partial<Trip> = {}) => answer(rules, { destinationId, stayMinutes, entry: at(14), ...x });
/** Asks by time in the garage, which is how most of the checks are stated. Attached garages are a 3-minute walk. */
const garage = (destinationId: string, minutes: number, x: Partial<Trip> = {}, walk = 3) => ask(destinationId, minutes - garageMinutes(1, walk) + 1, x);
const all = (a: ReturnType<typeof ask>) => [a.pick, ...a.backups].flatMap((o) => o ?? []);

it('offers a street meter only within its time limit', () => {
  expect(all(ask('the-grove', 30)).concat(all(ask('beverly-center', 30))).some((o) => o.facilityId.startsWith('meter-'))).toBe(true);
  expect(all(ask('westfield-century-city', 180)).some((o) => o.facilityId.startsWith('meter-'))).toBe(false);
});

it('loads and publishes everything', () => {
  expect(problems).toEqual([]);
  expect(held).toEqual([]);
});

describe('Century City requests', () => {
  const cc = 'westfield-century-city';
  it('3-hour movie', () => {
    const a = ask(cc, 180, { activity: 'movie' });
    expect(a.pick).toMatchObject({ garageMinutes: 191, cents: 1600, label: 'low' });
    expect(a.pick?.nearMiss?.cents).toBe(0);
  });
  it('2 h 45 min at AMC', () => expect(ask(cc, 165, { activity: 'movie' }).pick).toMatchObject({ garageMinutes: 176, cents: 0 }));
  it('2 h 30 min shopping', () => {
    const a = ask(cc, 150, { activity: 'shopping' });
    expect(a.pick).toMatchObject({ cents: 0, extraSpendCents: 1000, merchantId: 'gelsons-century-city' });
    expect(a.backups[0]).toMatchObject({ cents: 1400, extraSpendCents: 0, validationId: null });
    expect(all(a).some((o) => o.merchantId === 'amc-century-city')).toBe(false);
  });
  it('purchases off', () => expect(ask(cc, 150, { activity: 'shopping', willSpend: false }).pick).toMatchObject({ cents: 1400 }));
});

describe('by time in the garage', () => {
  it('Century City without validation', () => expect(all(garage('westfield-century-city', 180)).find((o) => o.validationId === null)).toMatchObject({ cents: 1400, label: 'low' }));
  it('Century City past the validation', () => expect(garage('westfield-century-city', 200, { activity: 'movie' }).pick).toMatchObject({ cents: 1600, label: 'low' }));
  it('The Grove with AMC', () => {
    expect(garage('the-grove', 240, { activity: 'movie' }).pick).toMatchObject({ cents: 500, facilityId: 'grove-garage' });
    expect(all(garage('the-grove', 241, { activity: 'movie' })).find((o) => o.facilityId === 'grove-garage')).toMatchObject({ cents: 2100, validationId: null });
  });
  it('Santa Monica weekday and weekend', () => {
    expect(garage('downtown-santa-monica', 120, { entry: at(14, 22) }).pick?.cents).toBe(300);
    expect(garage('downtown-santa-monica', 120, { entry: at(14, 26) }).pick?.cents).toBe(400);
  });
  it('FIGat7th, 4 hours on a weekday morning', () => {
    const a = garage('figat7th', 240, { activity: 'shopping', entry: at(9) });
    // The garage has no price past 3 hours. A street meter may still be offered.
    expect(all(a).some((o) => o.facilityId === 'figat7th-garage')).toBe(false);
    expect(a.shorter).toMatchObject([{ minutes: 180, cents: 400 }]);
  });
  it('FIGat7th evening flat rate', () => expect(garage('figat7th', 240, { activity: 'shopping', entry: at(17) }).pick?.cents).toBe(700));
  it('Ovation', () => {
    expect(garage('ovation-hollywood', 180, { activity: 'movie' }).pick?.cents).toBe(300);
    expect(garage('ovation-hollywood', 180, { activity: 'shopping' }).pick?.cents).toBe(1050);
  });
  it('Farmers Market with a merchant validation', () => expect(garage('farmers-market', 120, { activity: 'shopping' }).pick).toMatchObject({ cents: 700, facilityId: 'farmers-market-lot' }));
  it('Glendale Galleria', () => expect(garage('glendale-galleria', 180).pick?.cents).toBe(0));
  it('Ross at The Grove', () => {
    const short = garage('the-grove', 60, { activity: 'shopping', visiting: ['farmers-market-merchants'] });
    expect(all(short).some((o) => o.merchantId === 'farmers-market-merchants')).toBe(true);
    expect(all(short).some((o) => o.facilityId === 'ross-lot')).toBe(false);
    expect(short.gray).toMatchObject([{ facilityId: 'ross-lot', maxMinutes: 90 }]);
    expect(garage('the-grove', 180).gray).toEqual([]);
  });
});
