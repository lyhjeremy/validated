// Public parking lots and garages in Los Angeles County from OpenStreetMap (ODbL). No prices: those come only from checked rules.
// Usage: node scripts/map/lots.mjs
import { writeFileSync } from 'node:fs';

const query = `[out:json][timeout:180];area["wikidata"="Q104994"]->.a;nwr["amenity"="parking"](area.a);out center tags;`;
const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'user-agent': 'validated-parking-app' }, body: new URLSearchParams({ data: query }) });
if (!res.ok) throw new Error(`Overpass answered ${res.status}`);
const lots = [];
for (const e of (await res.json()).elements) {
  const t = e.tags ?? {};
  if (/^(private|permit|no|employees|residents|delivery)$/.test(t.access ?? '') || /^(street_side|lane)$/.test(t.parking ?? '')) continue;
  const built = /^(multi-storey|underground|rooftop)$/.test(t.parking ?? '');
  const name = t.name ?? t.operator ?? '';
  // Unnamed surface lots with nothing else known are mostly private driveways and loading areas.
  if (!name && !built && !t.fee && t.access !== 'yes' && t.access !== 'customers') continue;
  const at = e.center ?? e;
  const address = t['addr:street'] ? [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ') : '';
  lots.push([+at.lat.toFixed(5), +at.lon.toFixed(5), name, address, built ? 'g' : 'l', t.fee === 'no' ? 'free' : t.access === 'customers' ? 'customers' : '']);
}
writeFileSync('app/public/lots.json', JSON.stringify(lots));
console.log(`${lots.length} lots`);
