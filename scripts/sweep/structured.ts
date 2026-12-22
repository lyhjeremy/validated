// Turns a researched rule into the numbers the price engine needs, and refuses numbers the quote does not contain.
import { z } from 'zod';
import { RateSegment } from '../../shared/schemas/index.ts';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const days = z.array(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])).min(1);
const base = { lot: z.string().min(1), url: z.url(), quote: z.string(), days: days.optional(), startTime: clock.optional(), endTime: clock.optional() };

export const Rule = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('rate'), segments: z.array(RateSegment).min(1), dailyMaxCents: z.int().min(0).optional() }),
  z.object({ ...base, kind: z.literal('validation'), merchant: z.string().min(1), coveredMinutes: z.int().positive(), coveredTotalCents: z.int().min(0), minSpendCents: z.int().min(0).optional() }),
  z.object({ ...base, kind: z.literal('limit'), maxMinutes: z.int().positive() }),
  z.object({ ...base, kind: z.literal('free') }),
]);
export type Rule = z.infer<typeof Rule>;

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, ninety: 90 };

/** Every number written in a sentence, as digits or as a small number word, plus what "half hour" and "daily" imply. */
export function numbersIn(quote: string): Set<number> {
  const q = quote.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  const found = new Set((q.match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
  for (const [word, n] of Object.entries(WORDS)) if (new RegExp(`\\b${word}\\b`).test(q)) found.add(n);
  if (/half[ -](an )?hour/.test(q)) found.add(30);
  if (/\b(hour|hourly)\b/.test(q)) found.add(1);
  if (/\b(daily|all day|per day|day rate)\b/.test(q)) found.add(24);
  if (/\bfree\b|no charge|complimentary/.test(q)) found.add(0);
  return found;
}

/** The fields of a rule whose values the quote does not state. An empty list means the quote backs every number. */
export function unsupported(rule: Rule): string[] {
  const said = numbersIn(rule.quote);
  const money = (cents: number) => said.has(cents / 100) || (cents < 100 && said.has(cents));
  // A span may be written in minutes, hours or days.
  const time = (m: number) => m === 1440 || said.has(m) || said.has(m / 60) || said.has(m / 1440);
  const bad: string[] = [];
  if (rule.kind === 'rate') {
    for (const [i, s] of rule.segments.entries()) {
      const last = i === rule.segments.length - 1;
      if (s.kind === 'flat') { if (!money(s.totalCents)) bad.push('totalCents'); if (!last && !time(s.throughMinutes)) bad.push('throughMinutes'); }
      else { if (!money(s.addCents)) bad.push('addCents'); if (!time(s.everyMinutes)) bad.push('everyMinutes'); }
    }
    if (rule.dailyMaxCents !== undefined && !money(rule.dailyMaxCents)) bad.push('dailyMaxCents');
  }
  if (rule.kind === 'validation') {
    if (!time(rule.coveredMinutes)) bad.push('coveredMinutes');
    if (!money(rule.coveredTotalCents)) bad.push('coveredTotalCents');
    if (rule.minSpendCents !== undefined && !money(rule.minSpendCents)) bad.push('minSpendCents');
  }
  if (rule.kind === 'limit' && !time(rule.maxMinutes)) bad.push('maxMinutes');
  if (rule.kind === 'free' && !said.has(0)) bad.push('free');
  return bad;
}

type Source = { url: string; sourceType: 'official' | 'press' | 'directory'; date: string | null };
const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');

/** A rule is usable on an official page, or on two sites that agree. A source over a year old needs a second one. */
export function usable(rule: Rule, all: { rule: Rule; source?: Source }[], today: string): boolean {
  const key = (r: Rule) => JSON.stringify([r.kind, { ...r, url: 0, quote: 0, lot: 0 }]);
  const same = all.filter((x) => key(x.rule) === key(rule));
  const fresh = (s?: Source) => !s?.date || Date.parse(today) - Date.parse(s.date) <= 366 * 86_400_000;
  if (same.some((x) => x.source?.sourceType === 'official' && fresh(x.source))) return true;
  return new Set(same.map((x) => host(x.rule.url))).size >= 2 && same.some((x) => fresh(x.source));
}
