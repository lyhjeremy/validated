import { expect, it } from 'vitest';
import { loadData } from '../scripts/load-data.ts';
import { entryFromClock, fromLocal, parkedStatus, publishAreas } from '../shared/engine/index.ts';

// The Parked checks in docs/TASKS.md, on the real Century City rules.
const { rules } = publishAreas(loadData('data/areas').areas, '2026-12-21');
const rate = rules.rates.find((r) => r.rule.facilityId === 'cc-garage')?.rule ?? null;
const validation = rules.validations.find((v) => v.rule.id === 'cc-amc')?.rule ?? null;
const t = (hour: number, minute: number, day = 21) => fromLocal({ year: 2026, month: 12, day, hour, minute });
const base = { entry: t(14, 10), now: t(14, 20), walkMinutes: 3, rate, validation, ticketValidated: true };

it('validated: leave by 5:10, walk by 4:57', () => expect(parkedStatus(base)).toMatchObject({ leaveBy: t(17, 10), startWalkingBy: t(16, 57) }));
it('not validated: leave by 3:10', () => expect(parkedStatus({ ...base, ticketValidated: false }).leaveBy).toEqual(t(15, 10)));
it('ticking validated later moves leave-by', () => {
  expect(parkedStatus({ ...base, now: t(14, 45), ticketValidated: false }).leaveBy).toEqual(t(15, 10));
  expect(parkedStatus({ ...base, now: t(14, 45) }).leaveBy).toEqual(t(17, 10));
});
it('reads the ticket time across midnight and refuses the future', () => {
  expect(entryFromClock('23:30', t(0, 10, 22))).toEqual(t(23, 30, 21));
  expect(entryFromClock('14:10', t(14, 20))).toEqual(t(14, 10));
  expect(entryFromClock('14:30', t(14, 20))).toBeNull();
  expect(entryFromClock('7pm', t(14, 20))).toBeNull();
  expect(parkedStatus({ ...base, entry: t(23, 30), now: t(0, 10, 22) }).leaveBy).toEqual(t(2, 30, 22));
});
