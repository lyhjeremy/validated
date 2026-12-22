import { describe, expect, it } from 'vitest';
import { numbersIn, Rule, unsupported, usable } from '../scripts/sweep/structured.ts';

const url = 'https://example.com/parking';
const rate = (quote: string, segments: unknown, extra = {}) => Rule.parse({ kind: 'rate', lot: 'Garage', url, quote, segments, ...extra });

describe('numbers must be in the quote', () => {
  it('accepts prices and times the sentence states', () => {
    expect(unsupported(rate('$3 per half hour, $25 daily maximum', [{ kind: 'increment', everyMinutes: 30, addCents: 300, throughMinutes: 1440 }], { dailyMaxCents: 2500 }))).toEqual([]);
    expect(unsupported(rate('First two hours free', [{ kind: 'flat', throughMinutes: 120, totalCents: 0 }]))).toEqual([]);
    expect(unsupported(rate('Daily: $15', [{ kind: 'flat', throughMinutes: 1440, totalCents: 1500 }]))).toEqual([]);
  });
  it('refuses a price or a time the sentence does not state', () => {
    expect(unsupported(rate('Parking fees vary by event.', [{ kind: 'flat', throughMinutes: 1440, totalCents: 4000 }]))).toEqual(['totalCents']);
    expect(unsupported(Rule.parse({ kind: 'limit', lot: 'Lot', url, quote: 'Time limits are strictly enforced.', maxMinutes: 120 }))).toEqual(['maxMinutes']);
    expect(unsupported(Rule.parse({ kind: 'free', lot: 'Lot', url, quote: 'Parking is available in the garage.' }))).toEqual(['free']);
  });
  it('reads thousands and number words', () => {
    expect([...numbersIn('a fee of $1,200 for twelve months')]).toEqual(expect.arrayContaining([1200, 12]));
  });
});

describe('which rules can be used', () => {
  const rule = rate('$10 flat', [{ kind: 'flat', throughMinutes: 1440, totalCents: 1000 }]);
  const other = { ...rule, url: 'https://elsewhere.org/a' };
  const src = (sourceType: 'official' | 'press', date: string | null) => ({ url, sourceType, date });
  it('takes one current official page', () => expect(usable(rule, [{ rule, source: src('official', null) }], '2026-12-22')).toBe(true));
  it('needs a second site for press or an old official page', () => {
    expect(usable(rule, [{ rule, source: src('press', null) }], '2026-12-22')).toBe(false);
    expect(usable(rule, [{ rule, source: src('official', '2014-05-01') }], '2026-12-22')).toBe(false);
    expect(usable(rule, [{ rule, source: src('press', null) }, { rule: other, source: src('press', null) }], '2026-12-22')).toBe(true);
  });
});
