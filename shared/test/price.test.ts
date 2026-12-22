import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { base, garageMinutes, nearMiss, nextRise, type Schedule, validated } from '../engine/index.ts';
import { Rate } from '../schemas/index.ts';

const T: Schedule = { segments: [
  { kind: 'flat', throughMinutes: 60, totalCents: 0 }, { kind: 'flat', throughMinutes: 90, totalCents: 300 },
  { kind: 'increment', everyMinutes: 30, addCents: 100, throughMinutes: 300 }, { kind: 'flat', throughMinutes: 1440, totalCents: 3000 },
] };
const v = (overstay: 'void' | 'excess_difference' | 'excess_restart' | 'unknown') => ({ coveredMinutes: 180, coveredTotalCents: 0, overstay });

describe('cases listed in docs/RULES_ENGINE.md', () => {
  it.each([[60, 0], [61, 300], [90, 300], [91, 400], [180, 600], [200, 700], [240, 800], [300, 1000], [301, 3000], [1441, 'unknown']])('base %i min is %s', (m, c) => { expect(base(T, m)).toBe(c); });
  it.each([[180, 'void', 0], [181, 'void', 700], [200, 'void', 700], [240, 'excess_difference', 200], [240, 'excess_restart', 0], [180, 'unknown', 0], [181, 'unknown', 'unknown']] as const)('%i min, %s, is %s', (m, o, c) => { expect(validated(T, v(o), m)).toBe(c); });
});

describe('edges', () => {
  it.each([0, -5, 1.5, Number.NaN])('refuses %s minutes', (m) => { expect(() => base(T, m)).toThrow(RangeError); });
  it('applies the daily maximum', () => { expect(base({ ...T, dailyMaxCents: 1800 }, 301)).toBe(1800); });
  it('adds both walks and the exit', () => { expect(garageMinutes(180, 3)).toBe(191); });
  it('finds the last minute before a rise', () => { expect(nextRise((m) => base(T, m), 91)).toEqual({ minute: 120, from: 400, to: 500 }); });
  it('rejects segments that go backwards', () => {
    expect(Rate.safeParse({ id: 'r', facilityId: 'f', days: ['mon'], evidenceIds: ['e'], segments: [{ kind: 'flat', throughMinutes: 60, totalCents: 0 }, { kind: 'flat', throughMinutes: 60, totalCents: 1 }] }).success).toBe(false);
  });
  it('offers a shorter stay only at a real jump, not at each ordinary step', () => {
    expect(nearMiss((m) => base(T, m), 310)).toEqual({ minutes: 300, cents: 1000 });
    expect(nearMiss((m) => base(T, m), 240)).toBeNull();
  });
  it('never gets cheaper with time when each segment costs more', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1439 }), (m) => (base(T, m + 1) as number) >= (base(T, m) as number)));
  });
});
