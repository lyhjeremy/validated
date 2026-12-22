import { describe, expect, it } from 'vitest';
import { cleanFields, matchPlace, resolveTime } from '../engine/parse.ts';
import { entryFromClock } from '../engine/parked.ts';
import { toLocal } from '../engine/time.ts';

const places = [
  { id: 'grove', name: 'The Grove', kind: 'place', aliases: ['Grove', 'grove la'] },
  { id: 'cc', name: 'Westfield Century City', kind: 'place', aliases: ['Century City', 'Century City mall'] },
  { id: 'amc', name: 'AMC Century City 15', kind: 'merchant', aliases: [], parentId: 'cc' },
];

describe('the night the clocks go back', () => {
  it('reads 11 PM typed just after midnight as last night', () => {
    const now = new Date('2027-11-07T07:00:00Z'); // 12:00 AM on November 7
    for (const d of [resolveTime('23:00', now, 'past'), entryFromClock('23:00', now)]) expect(d?.toISOString()).toBe('2027-11-07T06:00:00.000Z');
  });
});

describe('matching a place', () => {
  it.each([['the grove', 'grove'], ['Grvoe', null], ['centry city', 'cc'], ['AMC Century City 15', 'cc'], ['dinner near century city mall', 'cc'], ['Disneyland', null], ['Hollywood', null], ['', null]])('%s', (phrase, id) => {
    expect(matchPlace(phrase, places)).toBe(id);
  });
});

describe('cleaning what the model said', () => {
  it('knows a driver who has already parked', () => {
    for (const s of ['just parked at the grove', 'I got here at 11:45', '两点进来的']) expect(cleanFields({ mode: 'find' }, s).mode).toBe('parked');
    expect(cleanFields({ mode: 'find' }, 'where can I park at the grove').mode).toBe('find');
  });
  it('survives nonsense', () => {
    for (const raw of [null, 5, 'x', [], { stayMinutes: 'two', color: 7, level: {}, minutesAgo: -4, place: 'none' }]) expect(cleanFields(raw, '2 hours ago')).toMatchObject({ stayMinutes: null, color: null, level: null, minutesAgo: null, place: null });
  });
});

describe('a spoken time', () => {
  const now = new Date('2026-12-22T22:20:00Z'); // 2:20 PM in Los Angeles
  const hm = (d: Date | null) => d && `${toLocal(d).day} ${toLocal(d).hour}:${toLocal(d).minute}`;
  it('takes the latest past time and the next future one', () => {
    expect(hm(resolveTime('2:10', now, 'past'))).toBe('22 14:10');
    expect(hm(resolveTime('11:30', now, 'past'))).toBe('22 11:30');
    expect(hm(resolveTime('7', now, 'future'))).toBe('22 19:0');
    expect(hm(resolveTime('11pm', now, 'past'))).toBe('21 23:0');
    expect(hm(resolveTime('210', now, 'past'))).toBe('22 14:10');
    expect(hm(resolveTime('1130', now, 'past'))).toBe('22 11:30');
    expect(resolveTime('later', now, 'past')).toBeNull();
  });
});
