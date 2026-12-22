// Every covered place against every kind of request, including the clock changes, and random input to the readers.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../worker/src/index.ts';
import { cleanFields, matchPlace, resolveTime } from '../shared/engine/parse.ts';
import { entryFromClock, parkedStatus } from '../shared/engine/parked.ts';
import { publishAreas } from '../shared/engine/publish-area.ts';
import { answer } from '../shared/engine/rank.ts';
import { rateAt } from '../shared/engine/time.ts';
import { loadData } from '../scripts/load-data.ts';

const { rules } = publishAreas(loadData('data/areas').areas, '2026-12-22');
const places = rules.destinations.filter((d) => d.kind === 'place');
// A week, plus the hours around both 2027 clock changes and a year boundary.
const times = [
  ...Array.from({ length: 7 * 8 }, (_, i) => new Date(Date.UTC(2027, 0, 4, 8) + i * 3 * 3_600_000)),
  ...['2027-03-14T09:30:00Z', '2027-03-14T10:30:00Z', '2027-11-07T08:30:00Z', '2027-11-07T09:30:00Z', '2027-01-01T07:59:00Z'].map((t) => new Date(t)),
];
const STAYS = [1, 29, 30, 31, 59, 60, 61, 89, 90, 91, 119, 120, 121, 180, 181, 239, 240, 241, 300, 480, 720, 1439, 1440];

describe.skipIf(!process.env.STRESS)('every place, stay and time', () => {
  it('answers without errors or impossible values', { timeout: 120_000 }, () => {
    const bad: string[] = [];
    let answers = 0;
    for (const place of places) for (const entry of times) for (const stayMinutes of STAYS) for (const willSpend of [true, false]) {
      const r = answer(rules, { destinationId: place.id, stayMinutes, entry, visiting: [], willSpend, maxWalkMinutes: 10 });
      answers++;
      for (const o of [r.pick, ...r.backups].flatMap((x) => x ?? [])) {
        const where = `${place.id} ${entry.toISOString()} ${stayMinutes} ${o.facilityId}`;
        if (!Number.isInteger(o.cents) || o.cents < 0 || o.cents > 50_000) bad.push(`price ${o.cents} ${where}`);
        if (o.leaveBy && o.leaveBy <= entry) bad.push(`leave-by before entry ${where}`);
        if (o.nearMiss && o.nearMiss.cents >= o.cents) bad.push(`near miss not cheaper ${where}`);
        if (!willSpend && o.extraSpendCents) bad.push(`spend without consent ${where}`);
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(answers).toBeGreaterThan(30_000);
  });
  it('never charges less for staying longer', { timeout: 120_000 }, () => {
    const bad: string[] = [];
    for (const place of places) for (const entry of times) for (const willSpend of [true, false]) {
      const seen = new Map<string, number>();
      for (const stayMinutes of STAYS) {
        const r = answer(rules, { destinationId: place.id, stayMinutes, entry, visiting: [], willSpend, maxWalkMinutes: 10 });
        for (const o of [r.pick, ...r.backups].flatMap((x) => x ?? [])) {
          const key = `${o.facilityId} ${o.validationId}`;
          if (o.cents < (seen.get(key) ?? 0)) bad.push(`${place.id} ${entry.toISOString()} ${key}: ${seen.get(key)} then ${o.cents} at ${stayMinutes} min`);
          seen.set(key, o.cents);
        }
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
  });
  it('counts down sensibly at every garage', { timeout: 60_000 }, () => {
    for (const f of rules.facilities) for (const entry of times) {
      const rate = rateAt(rules.rates.filter((r) => r.rule.facilityId === f.id).map((r) => r.rule), entry);
      for (const validation of [null, ...rules.validations.filter((v) => v.rule.facilityId === f.id).map((v) => v.rule)]) for (const later of [0, 1, 59, 241, 1500]) {
        const s = parkedStatus({ entry, now: new Date(entry.getTime() + later * 60_000), walkMinutes: 3, rate, validation, ticketValidated: true });
        expect(s.minutesParked).toBe(later);
        if (s.leaveBy) expect(s.leaveBy.getTime()).toBeGreaterThan(entry.getTime());
        if (s.minutesLeft !== null) expect(s.minutesLeft).toBeGreaterThanOrEqual(0);
        if (s.priceNow !== 'unknown') expect(s.priceNow).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('random input', () => {
  const runs = { numRuns: 3000 };
  it('never breaks the text readers', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), fc.anything(), (s, raw) => {
      cleanFields(raw, s);
      matchPlace(s, rules.destinations);
      const now = new Date('2027-03-14T10:30:00Z');
      for (const d of [resolveTime(s, now, 'past'), resolveTime(s, now, 'future'), entryFromClock(s, now)]) if (d) expect(Number.isNaN(d.getTime())).toBe(false);
    }), runs);
  });
  it('gives every clock reading a time that is not in the future', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }), fc.date({ min: new Date('2027-01-01'), max: new Date('2027-12-31'), noInvalidDate: true }), (h, m, now) => {
      const said = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      for (const d of [resolveTime(said, now, 'past'), entryFromClock(said, now)]) if (d) expect(d.getTime()).toBeLessThanOrEqual(now.getTime());
    }), runs);
  });
  it('never makes the server fail', async () => {
    const answers: unknown[] = ['', 'no', '{', '{"a":', null, undefined, 7, [], {}, { place: 5 }, { stayMinutes: 1e99 }];
    let turn = 0;
    const env: Env = { AI: { run: async () => ({ response: answers[turn++ % answers.length] }) }, PARSE_MODEL: 'm', SPEECH_MODEL: 's' };
    await fc.assert(fc.asyncProperty(fc.constantFrom('/api/parse', '/api/transcribe', '/api/data', '/api/health', '/', '/api/../etc'), fc.constantFrom('GET', 'POST', 'PUT', 'OPTIONS'), fc.oneof(fc.string(), fc.json(), fc.record({ text: fc.anything() }).map((o) => { try { return JSON.stringify(o) ?? ''; } catch { return ''; } })), async (path, method, body) => {
      const res = await worker.fetch(new Request(`http://x${path}`, { method, body: method === 'GET' ? undefined : body }), env);
      expect([200, 204, 400, 404, 405, 503]).toContain(res.status);
    }), { numRuns: 1500 });
  });
});
