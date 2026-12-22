/** Imports City of Los Angeles meter blocks within 10 minutes' walk of a covered place. Public-domain city data. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG } from '../../shared/engine/config.ts';
import type { Meter } from '../../shared/schemas/index.ts';
import { loadData } from '../load-data.ts';

const SOURCE = 'https://data.lacity.org/d/s49e-q6j2';
const RADIUS = Math.round((10 * CONFIG.walk.metersPerMinute) / CONFIG.walk.detour);
type Row = { blockface: string; raterange: string; timelimit: string; latlng: { latitude: string; longitude: string } };

const { areas, problems } = loadData('data/areas');
if (problems.length) throw new Error(problems.join('\n'));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

for (const { area, destinations } of areas) {
  if (area.city !== 'Los Angeles') continue;
  const spaces = new Map<string, { row: Row; serves: Set<string> }>();
  for (const d of destinations.filter((x) => x.kind === 'place')) {
    const q = new URLSearchParams({ $where: `within_circle(latlng,${d.lat},${d.lng},${RADIUS})`, $limit: '20000', $order: 'spaceid' });
    const res = await fetch(`https://data.lacity.org/resource/s49e-q6j2.json?${q}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`meter data: HTTP ${res.status}`);
    for (const row of (await res.json()) as (Row & { spaceid: string })[]) {
      const s = spaces.get(row.spaceid) ?? { row, serves: new Set<string>() };
      s.serves.add(d.id);
      spaces.set(row.spaceid, s);
    }
  }
  // A block often mixes meter types. Keep its most common one, and only a single stated price: a range varies by hour, and the hours are not published.
  const blocks = new Map<string, Map<string, { lat: number; lng: number; serves: Set<string> }[]>>();
  for (const { row, serves } of spaces.values()) {
    const kinds = blocks.get(row.blockface) ?? new Map();
    const key = `${row.raterange}|${row.timelimit}`;
    kinds.set(key, [...(kinds.get(key) ?? []), { lat: Number(row.latlng.latitude), lng: Number(row.latlng.longitude), serves }]);
    blocks.set(row.blockface, kinds);
  }
  const meters: Meter[] = [];
  for (const [block, kinds] of [...blocks].sort(([a], [b]) => a.localeCompare(b))) {
    const [key, list] = [...kinds].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] as [string, { lat: number; lng: number; serves: Set<string> }[]];
    const [rate, limit] = key.split('|') as [string, string];
    const price = /^\$(\d+)\.(\d\d)$/.exec(rate);
    const time = /^(\d+)(HR|MIN)$/.exec(limit);
    if (!price || !time) continue;
    const mean = (f: (s: { lat: number; lng: number }) => number) => Number((list.reduce((n, s) => n + f(s), 0) / list.length).toFixed(6));
    meters.push({
      id: `meter-${area.id}-${block.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      block, lat: mean((s) => s.lat), lng: mean((s) => s.lng),
      centsPerHour: Number(price[1]) * 100 + Number(price[2]),
      limitMinutes: Number(time[1]) * (time[2] === 'HR' ? 60 : 1),
      spaces: list.length, serves: [...new Set(list.flatMap((s) => [...s.serves]))].sort(),
    });
  }
  writeFileSync(join('data/areas', area.id, 'meters.json'), `${JSON.stringify({ source: SOURCE, checkedOn: today, meters }, null, 1)}\n`);
  console.log(`${area.id}: ${meters.length} blocks`);
}
