// The weekly job's decisions, with fetching and the model passed in. See docs/RESEARCH.md.
import { createHash } from 'node:crypto';
import { base, type PriceAt } from '../../shared/engine/price.ts';
import { Limit, Rate, Validation } from '../../shared/schemas/index.ts';

export type Kind = 'rates' | 'validations' | 'limits';
export type AnyRule = Rate | Validation | Limit;
export type Tracked = { kind: Kind; rule: AnyRule; evidenceId: string; soleSupport: boolean };
export type Source = { id: string; url: string; rules: Tracked[] };
export type Reading = { ruleId: string; found: boolean; rule?: unknown; quote?: string };
export type SourceState = { hash?: string; fails: number; pending: Record<string, { value: string; on: string }> };
export type Overrides = { confirmed: Record<string, string>; withdrawn: string[]; replaced: Record<string, AnyRule> };
export type State = Record<string, SourceState>;

const SCHEMAS = { rates: Rate, validations: Validation, limits: Limit } as const;
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
export const hashOf = (text: string) => createHash('sha256').update(squash(text)).digest('hex');
const sorted = (o: unknown): unknown => (Array.isArray(o) ? o.map(sorted) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])) : o);
/** Only the values count as a change, never ids or evidence. */
function values(r: AnyRule): string {
  const rest: Record<string, unknown> = { ...r };
  for (const k of ['id', 'facilityId', 'evidenceIds', 'claimKey']) delete rest[k];
  return JSON.stringify(sorted(rest));
}

function typicalCents(kind: Kind, r: AnyRule): number | null {
  if (kind === 'validations') return (r as Validation).coveredTotalCents;
  if (kind === 'limits') return null;
  const at: PriceAt = (t) => base(r as Rate, t);
  const p = at(180);
  return p === 'unknown' ? null : p;
}
const jumps = (a: number | null, b: number | null) => a !== null && b !== null && a > 0 && (b > a * 2 || b * 2 < a);
const sane = (kind: Kind, r: AnyRule) => {
  const money = JSON.stringify(r).match(/"\w*Cents":(\d+)/g) ?? [];
  return money.every((m) => Number(m.split(':')[1]) <= 15_000) && (kind !== 'validations' || (r as Validation).coveredMinutes <= 1440);
};

export type Deps = { fetchPage: (url: string) => Promise<string | null>; extract: (text: string, rules: Tracked[]) => Promise<Reading[]> };
export type Result = { state: State; overrides: Overrides; log: string[]; aborted: boolean };

export async function runWeekly(sources: Source[], before: State, prior: Overrides, today: string, deps: Deps): Promise<Result> {
  const state: State = structuredClone(before);
  const overrides: Overrides = structuredClone(prior);
  const log: string[] = [];
  const withdrawn = new Set<string>();
  const withdraw = (t: Tracked, why: string) => { withdrawn.add(t.rule.id); delete overrides.replaced[t.rule.id]; log.push(`withdraw ${t.rule.id}: ${why}`); };

  for (const source of sources) {
    const s = state[source.id] ?? { fails: 0, pending: {} };
    state[source.id] = s;
    const live = source.rules.filter((t) => !overrides.withdrawn.includes(t.rule.id)).map((t) => ({ ...t, rule: overrides.replaced[t.rule.id] ?? t.rule }));
    const text = await deps.fetchPage(source.url).catch(() => null);
    if (text === null) {
      s.fails += 1;
      log.push(`unreachable ${source.url} (${s.fails} in a row)`);
      if (s.fails >= 3) for (const t of live) if (t.soleSupport) withdraw(t, 'page gone for three checks');
      continue;
    }
    s.fails = 0;
    const hash = hashOf(text);
    if (hash === s.hash) { for (const t of live) overrides.confirmed[t.evidenceId] = today; continue; }

    let readings: Reading[];
    try { readings = await deps.extract(text, live); } catch (e) { log.push(`not read ${source.url}: ${(e as Error).message}`); continue; }
    for (const t of live) {
      const r = readings.find((x) => x.ruleId === t.rule.id);
      if (!r) continue;
      let value = 'gone';
      let next: AnyRule | null = null;
      if (r.found) {
        // A rule is only believed with words that are really on the page.
        if (!r.quote || !squash(text).includes(squash(r.quote))) { log.push(`rejected ${t.rule.id}: the supporting text is not on the page`); continue; }
        const parsed = SCHEMAS[t.kind].safeParse({ ...(r.rule as object), id: t.rule.id, facilityId: t.rule.facilityId, evidenceIds: t.rule.evidenceIds, ...(t.rule.claimKey ? { claimKey: t.rule.claimKey } : {}) });
        if (!parsed.success || !sane(t.kind, parsed.data)) { log.push(`rejected ${t.rule.id}: not a believable rule`); continue; }
        next = parsed.data;
        value = values(next);
      }
      if (next && value === values(t.rule)) { overrides.confirmed[t.evidenceId] = today; delete s.pending[t.rule.id]; continue; }
      const seen = s.pending[t.rule.id];
      if (!seen || seen.value !== value || seen.on >= today) {
        if (!seen || seen.value !== value) s.pending[t.rule.id] = { value, on: today };
        log.push(`waiting ${t.rule.id}: changed, needs a second reading on a later day`);
        continue;
      }
      delete s.pending[t.rule.id];
      if (!next) { if (t.soleSupport) withdraw(t, 'no longer on the page'); continue; }
      if (jumps(typicalCents(t.kind, t.rule), typicalCents(t.kind, next))) { withdraw(t, 'price more than doubled or halved'); continue; }
      overrides.replaced[t.rule.id] = next;
      overrides.confirmed[t.evidenceId] = today;
      log.push(`publish ${t.rule.id}`);
    }
    // Keep the old hash while anything waits, so the second run reads the page again.
    if (!Object.keys(s.pending).length) s.hash = hash;
  }

  const total = new Set(sources.flatMap((x) => x.rules.map((t) => t.rule.id))).size;
  if (withdrawn.size > total / 3) return { state: before, overrides: prior, log: [...log, `stopped: ${withdrawn.size} of ${total} rules would be withdrawn, so the reader is probably broken`], aborted: true };
  overrides.withdrawn = [...new Set([...overrides.withdrawn, ...withdrawn])];
  return { state, overrides, log, aborted: false };
}
