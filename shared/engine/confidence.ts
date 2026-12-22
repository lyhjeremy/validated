import type { Evidence } from '../schemas/index.ts';
import { CONFIG } from './config.ts';

const C = CONFIG.confidence;
export type Label = 'high' | 'medium' | 'low';
const ageDays = (day: string, today: string) => Math.max(0, (Date.parse(today) - Date.parse(day)) / 86_400_000);
/** The day a claim is taken to date from. */
export const effectiveDate = (e: Evidence): string =>
  e.undated ? new Date(Date.parse(e.observedOn) - C.halfLifeDays[e.sourceType] * 86_400_000).toISOString().slice(0, 10) : e.observedOn;
const weigh = (e: Evidence, today: string) => C.weight[e.sourceType] * 0.5 ** (ageDays(effectiveDate(e), today) / C.halfLifeDays[e.sourceType]);

/** Copies of one original count once, at the strongest copy's weight. */
function independent(items: Evidence[], today: string): Evidence[] {
  const best = new Map<string, Evidence>();
  for (const e of items) {
    const key = e.originId ?? e.id;
    const old = best.get(key);
    if (!old || weigh(e, today) > weigh(old, today)) best.set(key, e);
  }
  return [...best.values()];
}
const combine = (items: Evidence[], today: string) => 1 - independent(items, today).reduce((p, e) => p * (1 - weigh(e, today)), 1);

export function score(evidence: Evidence[], today: string): number {
  const yes = evidence.filter((e) => e.supports);
  const raw = combine(yes, today) * (1 - combine(evidence.filter((e) => !e.supports), today));
  return yes.some((e) => e.sourceType === 'official') ? raw : Math.min(raw, C.unofficialCap);
}
const labelOf = (s: number): Label => (s >= C.high ? 'high' : s >= C.medium ? 'medium' : 'low');

export type Candidate<T> = { rule: T; evidence: Evidence[]; tieCents?: number };
export type Verdict<T> =
  | { status: 'published'; rule: T; label: Label; lastConfirmed: string; disagreement: boolean; others: T[] }
  | { status: 'held'; reason: 'no_support' | 'one_unofficial_source' | 'too_old' };

/** The publishing rule in docs/RESEARCH.md, plus aging. Candidates all answer the same question. */
export function publish<T>(candidates: Candidate<T>[], today: string, grayArea = false): Verdict<T> {
  const rows = candidates.flatMap((c) => {
    const yes = c.evidence.filter((e) => e.supports);
    if (!yes.length) return [];
    const newest = yes.map(effectiveDate).sort().at(-1) as string;
    return [{ ...c, yes, newest, official: yes.some((e) => e.sourceType === 'official'), score: score(c.evidence, today) }];
  });
  if (!rows.length) return { status: 'held', reason: 'no_support' };
  const fresh = grayArea ? rows : rows.filter((r) => ageDays(r.newest, today) <= C.hideAfterDays);
  if (!fresh.length) return { status: 'held', reason: 'too_old' };
  fresh.sort((a, b) => Number(b.official) - Number(a.official) || b.score - a.score || b.newest.localeCompare(a.newest) || (b.tieCents ?? 0) - (a.tieCents ?? 0));
  const top = fresh[0] as (typeof fresh)[number];
  const newerNo = top.evidence.some((e) => !e.supports && effectiveDate(e) >= top.newest);
  const disagreement = fresh.length > 1 || newerNo;
  const corroborated = independent(top.yes, today).length >= 2;
  if (!grayArea && !top.official && !corroborated && !disagreement) return { status: 'held', reason: 'one_unofficial_source' };
  const label = grayArea || (disagreement && !top.official) ? 'low' : labelOf(top.score);
  // Shown to drivers, so only a date a source really carries. Empty when none does.
  const lastConfirmed = top.yes.filter((e) => !e.undated).map((e) => e.observedOn).sort().at(-1) ?? '';
  return { status: 'published', rule: top.rule, label, lastConfirmed, disagreement, others: rows.filter((r) => r !== top).map((r) => r.rule) };
}

const order: Label[] = ['low', 'medium', 'high'];
export const lowest = (labels: Label[]): Label => order.find((l) => labels.includes(l)) ?? 'low';
