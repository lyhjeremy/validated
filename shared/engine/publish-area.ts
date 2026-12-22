import type { AreaData, Evidence, Facility, Limit, Rate, Validation } from '../schemas/index.ts';
import { publish } from './confidence.ts';
import type { Published, Rules } from './rank.ts';

export type Held = { ruleId: string; reason: 'no_support' | 'one_unofficial_source' | 'too_old' };
export type Publication = { rules: Rules; held: Held[] };

type Rule = Rate | Validation | Limit;

/** Applies the publishing rule to every claim in the data. Rows sharing a claimKey compete. */
export function publishAreas(areas: AreaData[], today: string): Publication {
  const held: Held[] = [];
  const facilities: Facility[] = areas.flatMap((a) => a.facilities);
  const evidence = new Map<string, Evidence>(areas.flatMap((a) => a.evidence).map((e) => [e.id, e]));
  const gray = new Set(facilities.filter((f) => f.grayArea).map((f) => f.id));

  const settle = <T extends Rule>(rows: T[], tieCents: (r: T) => number): Published<T>[] => {
    const claims = new Map<string, T[]>();
    for (const r of rows) claims.set(r.claimKey ?? r.id, [...(claims.get(r.claimKey ?? r.id) ?? []), r]);
    return [...claims.values()].flatMap((group) => {
      const candidates = group.map((rule) => ({ rule, tieCents: tieCents(rule), evidence: rule.evidenceIds.flatMap((id) => evidence.get(id) ?? []) }));
      const verdict = publish(candidates, today, group.some((r) => gray.has(r.facilityId)));
      if (verdict.status === 'published') return [{ rule: verdict.rule, label: verdict.label, lastConfirmed: verdict.lastConfirmed }];
      held.push(...group.map((r) => ({ ruleId: r.id, reason: verdict.reason })));
      return [];
    });
  };

  return {
    held,
    rules: {
      facilities,
      destinations: areas.flatMap((a) => a.destinations),
      rates: settle(areas.flatMap((a) => a.rates), (r) => r.dailyMaxCents ?? r.segments.at(-1)?.throughMinutes ?? 0),
      validations: settle(areas.flatMap((a) => a.validations), (v) => v.coveredTotalCents),
      limits: settle(areas.flatMap((a) => a.limits), () => 0),
    },
  };
}
