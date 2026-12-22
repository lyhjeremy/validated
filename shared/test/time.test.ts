import { describe, expect, it } from 'vitest';
import { addMinutes, fromLocal, legality, parkedStatus, rateAt, toLocal } from '../engine/index.ts';
import { DAYS, type Limit, type Rate, type Validation } from '../schemas/index.ts';

const la = (month: number, day: number, hour: number, minute = 0, year = 2026) => fromLocal({ year, month, day, hour, minute });
const rate = (id: string, x: Partial<Rate> = {}): Rate => ({ id, facilityId: 'f', days: [...DAYS], segments: [{ kind: 'flat', throughMinutes: 60, totalCents: 0 }, { kind: 'flat', throughMinutes: 1440, totalCents: 1400 }], evidenceIds: ['e'], ...x });
const limit = (x: Partial<Limit>): Limit => ({ id: 'l', facilityId: 'f', kind: 'no_parking', days: [...DAYS], evidenceIds: ['e'], ...x });

describe('Los Angeles time', () => {
  it('round-trips in summer and winter', () => {
    expect(la(7, 1, 9).toISOString()).toBe('2026-07-01T16:00:00.000Z');
    expect(la(12, 21, 9).toISOString()).toBe('2026-12-21T17:00:00.000Z');
  });
  it('counts real minutes when clocks go forward', () => { expect(toLocal(addMinutes(la(3, 8, 1, 30), 60))).toMatchObject({ hour: 3, minute: 30 }); });
  it('counts real minutes when clocks go back', () => { expect(toLocal(addMinutes(la(11, 1, 0, 30), 120))).toMatchObject({ hour: 1, minute: 30 }); });
  it('moves a skipped spring time forward', () => { expect(toLocal(la(3, 8, 2, 30))).toMatchObject({ hour: 3, minute: 30 }); });
});

describe('entry-time rates', () => {
  const day = rate('day', { days: ['mon', 'tue', 'wed', 'thu', 'fri'], startTime: '06:00', endTime: '16:00' });
  const night = rate('night', { days: ['fri'], startTime: '18:00', endTime: '03:00' });
  it('switches at the start time', () => {
    expect(rateAt([day, night], la(12, 18, 15, 59))?.id).toBe('day');
    expect(rateAt([day, night], la(12, 18, 16))).toBeNull();
    expect(rateAt([day, night], la(12, 18, 18))?.id).toBe('night');
  });
  it('carries Friday night into Saturday morning only', () => {
    expect(rateAt([night], la(12, 19, 2, 59))?.id).toBe('night');
    expect(rateAt([night], la(12, 19, 3))).toBeNull();
    expect(rateAt([night], la(12, 18, 2))).toBeNull();
  });
});

describe('street limits', () => {
  it('checks the whole stay, not just arrival', () => {
    const l = [limit({ startTime: '16:00', endTime: '19:00' })];
    expect(legality(l, la(12, 21, 14), 120)).toMatchObject({ legal: true, leaveBy: la(12, 21, 16) });
    expect(legality(l, la(12, 21, 14), 121).legal).toBe(false);
  });
  it('allows a time limit that outlasts its hours', () => {
    const l = [limit({ kind: 'time_limit', maxMinutes: 120, startTime: '08:00', endTime: '18:00' })];
    expect(legality(l, la(12, 21, 16, 30), 240).legal).toBe(true);
    expect(legality(l, la(12, 21, 15), 121).legal).toBe(false);
  });
  it('applies week-of-month rules', () => {
    const l = [limit({ days: ['mon'], weeksOfMonth: [1, 3], startTime: '08:00', endTime: '10:00' })];
    expect(legality(l, la(12, 21, 8), 30).legal).toBe(false);
    expect(legality(l, la(12, 28, 8), 30).legal).toBe(true);
  });
});

describe('parked, at Century City with a 3-minute walk', () => {
  const validation: Validation = { id: 'v', facilityId: 'f', merchantId: 'm', requirement: { kind: 'ticket' }, coveredMinutes: 180, coveredTotalCents: 0, overstay: 'void', stackable: false, evidenceIds: ['e'] };
  const at = (now: Date, ticketValidated: boolean, entry = la(12, 21, 14, 10)) => parkedStatus({ entry, now, walkMinutes: 3, rate: rate('r'), validation, ticketValidated });
  it('counts from the entry time', () => { expect(at(la(12, 21, 14, 20), true)).toMatchObject({ leaveBy: la(12, 21, 17, 10), startWalkingBy: la(12, 21, 16, 57), minutesLeft: 170, state: 'plenty' }); });
  it('uses the free hour until the ticket is validated', () => {
    expect(at(la(12, 21, 14, 45), false).leaveBy).toEqual(la(12, 21, 15, 10));
    expect(at(la(12, 21, 14, 45), true).leaveBy).toEqual(la(12, 21, 17, 10));
  });
  it('moves through every state', () => {
    expect(at(la(12, 21, 16, 45), true).state).toBe('soon');
    expect(at(la(12, 21, 16, 57), true).state).toBe('walk');
    expect(at(la(12, 21, 17, 10), true).state).toBe('walk');
    expect(at(la(12, 21, 17, 11), true)).toMatchObject({ state: 'over', priceNow: 1400 });
  });
  it('crosses midnight', () => { expect(at(la(12, 21, 23, 40), true, la(12, 21, 23, 30)).leaveBy).toEqual(la(12, 22, 2, 30)); });
  it('refuses an entry in the future', () => { expect(() => at(la(12, 21, 14), true)).toThrow(RangeError); });
});
