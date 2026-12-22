import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { DAYS } from '../shared/schemas/index.ts';
import { windows } from '../shared/engine/time.ts';
import { Area, type AreaData, Destination, Evidence, Facility, MeterFile, type Rate, RulesFile } from '../shared/schemas/index.ts';

type Loaded = { areas: AreaData[]; problems: string[] };

export function loadData(root: string): Loaded {
  const problems: string[] = [];
  const areas: AreaData[] = [];
  const read = <T>(file: string, schema: z.ZodType<T>): T | null => {
    if (!existsSync(file)) { problems.push(`${file}: file is missing`); return null; }
    let raw: unknown;
    try { raw = parse(readFileSync(file, 'utf8')); } catch (e) { problems.push(`${file}: not valid YAML (${(e as Error).message.split('\n')[0]})`); return null; }
    const r = schema.safeParse(raw);
    if (r.success) return r.data;
    for (const i of r.error.issues) problems.push(`${file}: ${i.path.map((p) => (typeof p === 'number' ? `[${p}]` : String(p))).join('.').replaceAll('.[', '[') || '(file)'}: ${i.message}`);
    return null;
  };
  const dirs = existsSync(root) ? readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory()).sort() : [];
  const owner = new Map<string, string>();
  for (const d of dirs) {
    const at = (f: string) => join(root, d, f);
    const area = read(at('area.yaml'), Area);
    const destinations = read(at('destinations.yaml'), z.array(Destination));
    const facilities = read(at('facilities.yaml'), z.array(Facility));
    const rules = read(at('rules.yaml'), RulesFile);
    const evidence = read(at('evidence.yaml'), z.array(Evidence));
    if (!area || !destinations || !facilities || !rules || !evidence) continue;
    if (area.id !== d) problems.push(`${at('area.yaml')}: id: must match the folder name "${d}"`);
    const unique = (file: string, rows: { id: string }[]) => rows.forEach((r, i) => {
      const before = owner.get(r.id);
      if (before) problems.push(`${at(file)}: [${i}].id: "${r.id}" is already used in ${before}`);
      owner.set(r.id, at(file));
    });
    unique('destinations.yaml', destinations); unique('facilities.yaml', facilities);
    const kinds = ['rates', 'validations', 'limits'] as const;
    for (const k of kinds) unique('rules.yaml', rules[k]);
    unique('evidence.yaml', evidence);
    const has = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));
    const D = has(destinations); const F = has(facilities); const E = has(evidence);
    const need = (ok: boolean, file: string, path: string, value: string) => { if (!ok) problems.push(`${at(file)}: ${path}: "${value}" does not exist`); };
    destinations.forEach((x, i) => { if (x.parentId) need(D.has(x.parentId), 'destinations.yaml', `[${i}].parentId`, x.parentId); });
    facilities.forEach((x, i) => {
      need(x.areaId === area.id, 'facilities.yaml', `[${i}].areaId`, x.areaId);
      for (const key of ['serves', 'customerOf'] as const) x[key].forEach((id, j) => { need(D.has(id), 'facilities.yaml', `[${i}].${key}[${j}]`, id); });
      for (const id of Object.keys(x.walkMinutes)) need(D.has(id), 'facilities.yaml', `[${i}].walkMinutes`, id);
    });
    const used = new Set<string>();
    for (const k of kinds) rules[k].forEach((x, i) => {
      need(F.has(x.facilityId), 'rules.yaml', `${k}[${i}].facilityId`, x.facilityId);
      x.evidenceIds.forEach((id, j) => { used.add(id); need(E.has(id), 'rules.yaml', `${k}[${i}].evidenceIds[${j}]`, id); });
      if (!evidence.some((e) => x.evidenceIds.includes(e.id) && e.supports)) problems.push(`${at('rules.yaml')}: ${k}[${i}].evidenceIds: nothing supports this rule`);
    });
    rules.validations.forEach((v, i) => { need(D.has(v.merchantId), 'rules.yaml', `validations[${i}].merchantId`, v.merchantId); });
    evidence.forEach((e, i) => { if (!used.has(e.id)) problems.push(`${at('evidence.yaml')}: [${i}].id: "${e.id}" is not used by any rule`); });
    for (const [i, a] of rules.rates.entries()) for (const [j, b] of rules.rates.slice(i + 1).entries()) {
      if (a.facilityId === b.facilityId && (!a.claimKey || a.claimKey !== b.claimKey) && overlaps(a, b)) problems.push(`${at('rules.yaml')}: rates[${i + 1 + j}]: covers the same hours as "${a.id}"; share a claimKey if they compete`);
    }
    const loaded: AreaData = { area, destinations, facilities, evidence, ...rules };
    if (existsSync(at('meters.json'))) {
      const file = read(at('meters.json'), MeterFile);
      if (file) {
        file.meters.forEach((m, i) => { for (const s of m.serves) need(D.has(s), 'meters.json', `meters[${i}].serves`, s); });
        addMeters(loaded, file);
      }
    }
    areas.push(loaded);
  }
  applyOverrides(areas, join(root, '..', 'overrides.json'));
  return { areas, problems };
}

type Overrides = { confirmed?: Record<string, string>; withdrawn?: string[]; replaced?: Record<string, unknown> };

/** What the weekly job has confirmed, replaced or withdrawn, laid over the hand-read files. */
export function applyOverrides(areas: AreaData[], file: string): void {
  if (!existsSync(file)) return;
  const o = JSON.parse(readFileSync(file, 'utf8')) as Overrides;
  const gone = new Set(o.withdrawn ?? []);
  const apply = <T extends { id: string }>(rows: T[]) => rows.filter((r) => !gone.has(r.id)).map((r) => (o.replaced?.[r.id] as T | undefined) ?? r);
  for (const a of areas) {
    a.rates = apply(a.rates); a.validations = apply(a.validations); a.limits = apply(a.limits);
    a.evidence = a.evidence.map((e) => { const on = o.confirmed?.[e.id]; return on && on > e.observedOn ? { ...e, observedOn: on, checkedOn: on, undated: false } : e; });
  }
}

/** Meter blocks become street facilities. Price and limit apply all day, the cautious reading while hours are unpublished. */
function addMeters(to: AreaData, file: MeterFile): void {
  const evidenceId = `ladot-meters-${to.area.id}`;
  if (!file.meters.length) return;
  to.evidence.push({ id: evidenceId, sourceType: 'official', title: 'LADOT metered parking inventory', url: file.source, observedOn: file.checkedOn, checkedOn: file.checkedOn, supports: true, summary: 'Hourly rate and time limit by block. Hours are not listed.' });
  for (const m of file.meters) {
    const tenth = m.centsPerHour % 10 === 0;
    to.facilities.push({ id: m.id, areaId: to.area.id, name: `Street meters, ${m.block}`, kind: 'street', access: 'public', customerOf: [], serves: m.serves, walkMinutes: {}, grayArea: false, entrances: [{ name: m.block, lat: m.lat, lng: m.lng, address: m.block }] });
    to.rates.push({ id: `${m.id}-rate`, facilityId: m.id, days: [...DAYS], segments: [{ kind: 'increment', everyMinutes: tenth ? 6 : 60, addCents: tenth ? m.centsPerHour / 10 : m.centsPerHour, throughMinutes: 1440 }], evidenceIds: [evidenceId] });
    to.limits.push({ id: `${m.id}-limit`, facilityId: m.id, kind: 'time_limit', days: [...DAYS], maxMinutes: m.limitMinutes, evidenceIds: [evidenceId] });
  }
}

function overlaps(a: Rate, b: Rate): boolean {
  const from = new Date('2026-06-01T07:00:00Z');
  const to = new Date('2026-06-08T07:00:00Z');
  const wb = windows(b, from, to);
  return windows(a, from, to).some((x) => wb.some((y) => x.start < y.end && y.start < x.end));
}
