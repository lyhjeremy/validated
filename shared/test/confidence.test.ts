import { describe, expect, it } from 'vitest';
import { publish, score } from '../engine/index.ts';
import type { Evidence } from '../schemas/index.ts';

let n = 0;
const ev = (sourceType: Evidence['sourceType'], observedOn: string, x: Partial<Evidence> = {}): Evidence => ({ id: `e${n++}`, sourceType, title: 't', url: 'https://example.com', observedOn, checkedOn: observedOn, supports: true, summary: 's', ...x });
const plus = (d: number) => new Date(Date.UTC(2026, 11, 21 + d)).toISOString().slice(0, 10);
const day0 = plus(0);

describe('publishing rule', () => {
  it('publishes an official page as High', () => { expect(publish([{ rule: 1, evidence: [ev('official', day0)] }], day0)).toMatchObject({ status: 'published', label: 'high' }); });
  it('holds back one unofficial source', () => { expect(publish([{ rule: 1, evidence: [ev('press', day0)] }], day0)).toEqual({ status: 'held', reason: 'one_unofficial_source' }); });
  it('counts copies of one original once', () => { expect(publish([{ rule: 1, evidence: [ev('press', day0, { originId: 'o' }), ev('forum', day0, { originId: 'o' })] }], day0).status).toBe('held'); });
  it('caps unofficial sources below High', () => { expect(score(Array.from({ length: 6 }, () => ev('press', day0)), day0)).toBe(0.79); });
  it('names one winner, Low, when sources disagree', () => {
    expect(publish([{ rule: 'a', evidence: [ev('forum', day0)] }, { rule: 'b', evidence: [ev('directory', day0)] }], day0)).toMatchObject({ rule: 'b', label: 'low', others: ['a'] });
  });
  it('lets an official source beat any number of unofficial ones', () => {
    expect(publish([{ rule: 'a', evidence: [ev('official', plus(-100))] }, { rule: 'b', evidence: [ev('press', day0), ev('press', day0), ev('press', day0)] }], day0)).toMatchObject({ rule: 'a' });
  });
  it('breaks a tie with the newer source, then the higher price', () => {
    expect(publish([{ rule: 'a', evidence: [ev('forum', day0)], tieCents: 600 }, { rule: 'b', evidence: [ev('forum', day0)], tieCents: 1900 }], day0)).toMatchObject({ rule: 'b' });
  });
  it('marks a rule Low when something newer contradicts it', () => {
    expect(publish([{ rule: 1, evidence: [ev('press', plus(-30)), ev('press', plus(-30)), ev('forum', day0, { supports: false })] }], day0)).toMatchObject({ label: 'low', disagreement: true });
  });
});

describe('aging', () => {
  const two = [ev('forum', day0), ev('forum', day0)];
  it.each([[0, 'medium'], [40, 'medium'], [41, 'low'], [60, 'low'], [180, 'low']])('two agreeing reports at %i days are %s', (d, label) => { expect(publish([{ rule: 1, evidence: two }], plus(d as number))).toMatchObject({ status: 'published', label }); });
  it('hides them at 181 days', () => { expect(publish([{ rule: 1, evidence: two }], plus(181))).toEqual({ status: 'held', reason: 'too_old' }); });
  it('keeps a gray-area lot, always Low', () => { expect(publish([{ rule: 1, evidence: [ev('owner', day0)] }], plus(900), true)).toMatchObject({ status: 'published', label: 'low' }); });
});
