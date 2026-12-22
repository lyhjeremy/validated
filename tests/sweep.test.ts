import { describe, expect, it } from 'vitest';
import { checkQuote, pickTrial, Report } from '../scripts/sweep/lib.ts';

const place = (id: string, kind: string, city: string) => ({ id, name: id, kind, city, lat: 34, lng: -118 });

describe('sweep', () => {
  it('mixes kinds and cities', () => {
    const picked = pickTrial([place('a', 'mall', 'X'), place('b', 'mall', 'X'), place('c', 'mall', 'Y'), place('d', 'beach', 'Z')], 3);
    expect(picked.map((p) => p.id)).toEqual(['a', 'd', 'c']);
    expect(pickTrial([place('a', 'mall', 'X')], 100)).toHaveLength(1);
  });
  it('checks quotes against the page', () => {
    expect(checkQuote('Enjoy 2 hours FREE, with validation.', '2 hours free with validation')).toBe('ok');
    expect(checkQuote('Parking is $5', 'Parking is free all day')).toBe('missing');
    expect(checkQuote(null, 'anything at all')).toBe('unread');
    expect(checkQuote('the', 'the')).toBe('missing');
  });
  it('refuses a report that is not in the agreed shape', () => {
    expect(Report.safeParse({ status: 'maybe' }).success).toBe(false);
  });
});
