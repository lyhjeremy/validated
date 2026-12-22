// Draws the two charts in the write-up from the price engine and the trial files. Usage: npx tsx scripts/figures.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { publishAreas } from '../shared/engine/publish-area.ts';
import { answer } from '../shared/engine/rank.ts';
import { loadData } from './load-data.ts';

const INK = '#1C1E1B', MUTED = '#52564E', RULE = '#C6C7BF', PAPER = '#F5F5F0', TEAL = '#0090A8', ORANGE = '#C8581B';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const text = (x: number, y: number, s: string, extra = '') => `<text x="${x}" y="${y}" ${extra}>${esc(s)}</text>`;
const svg = (w: number, h: number, title: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}" font-family="Helvetica, Arial, sans-serif" font-size="14" fill="${INK}">\n<rect width="${w}" height="${h}" fill="${PAPER}"/>\n${body}\n</svg>\n`;
mkdirSync('figures', { recursive: true });

// 1. A movie at Westfield Century City: the price by length of stay, with and without the cinema's validation.
const rules = publishAreas(loadData('data/areas').areas, '2026-12-22').rules;
const place = rules.destinations.find((d) => d.name === 'Westfield Century City');
const cinema = rules.destinations.find((d) => d.parentId === place?.id && /amc/i.test(d.name));
if (!place || !cinema) throw new Error('Century City or its cinema is missing');
const price = (minutes: number, visiting: string[]) => answer(rules, { destinationId: place.id, stayMinutes: minutes, entry: new Date('2026-12-22T21:00:00Z'), visiting, willSpend: false, maxWalkMinutes: 5 }).pick?.cents;
const stays = Array.from({ length: 19 }, (_, i) => 30 + i * 15);
const series = [{ name: 'Ticket not validated', color: ORANGE, v: stays.map((m) => price(m, [])) }, { name: 'With AMC validation', color: TEAL, v: stays.map((m) => price(m, [cinema.id])) }];
const top = Math.ceil(Math.max(...series.flatMap((s) => s.v.map((c) => c ?? 0))) / 1000) * 1000;
const X = (m: number) => 60 + ((m - 30) / 270) * 640, Y = (c: number) => 320 - (c / top) * 240;
let body = text(24, 30, 'A movie at Westfield Century City, arriving at 1 PM', 'font-size="18" font-weight="700"') + text(24, 52, 'Parking price by length of stay, buying nothing just to save on it', `fill="${MUTED}"`);
for (let c = 0; c <= top; c += 1000) body += `<line x1="60" x2="700" y1="${Y(c)}" y2="${Y(c)}" stroke="${RULE}"/>` + text(50, Y(c) + 5, `$${Math.round(c / 100)}`, `text-anchor="end" fill="${MUTED}"`);
for (const m of [60, 120, 180, 240, 300]) body += text(X(m), 344, `${m / 60} hr`, `text-anchor="middle" fill="${MUTED}"`);
for (const [i, s] of series.entries()) {
  const points = stays.flatMap((m, j) => (s.v[j] === undefined ? [] : [[X(m), Y(s.v[j] as number)] as const]));
  body += `<path d="${points.map(([x, y], j) => (j ? `H${x}V${y}` : `M${x} ${y}`)).join('')}" fill="none" stroke="${s.color}" stroke-width="${i ? 4 : 3}"/>`;
  body += `<rect x="${60 + i * 230}" y="362" width="18" height="6" fill="${s.color}"/>` + text(86 + i * 230, 370, s.name);
}
writeFileSync('figures/validation.svg', svg(724, 388, 'Parking price by length of stay at Westfield Century City, with and without cinema validation', body));

// 2. The research trial: how often each kind of place had a publishable answer.
type Trial = { place: { kind: string }; report: { status: string } };
const trial = readdirSync('data/sweep').map((f) => JSON.parse(readFileSync(`data/sweep/${f}`, 'utf8')) as Trial);
const kinds = [...new Set(trial.map((t) => t.place.kind))].map((k) => {
  const all = trial.filter((t) => t.place.kind === k);
  return { label: (k.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())), found: all.filter((t) => t.report.status === 'published').length, of: all.length };
}).sort((a, b) => b.found / b.of - a.found / a.of || a.label.localeCompare(b.label));
const total = trial.filter((t) => t.report.status === 'published').length;
let bars = text(24, 30, `Research trial: ${total} of ${trial.length} places had a publishable answer`, 'font-size="18" font-weight="700"') + text(24, 52, 'Share of each kind of place, with counts', `fill="${MUTED}"`);
kinds.forEach((k, i) => {
  const y = 72 + i * 24, w = (k.found / k.of) * 440;
  bars += text(180, y + 13, k.label, 'text-anchor="end"') + `<rect x="192" y="${y}" width="440" height="16" fill="${RULE}" opacity=".45"/><rect x="192" y="${y}" width="${w}" height="16" fill="${TEAL}"/>` + text(646, y + 13, `${k.found} of ${k.of}`, `fill="${MUTED}"`);
});
writeFileSync('figures/trial.svg', svg(724, 84 + kinds.length * 24, `Publishable answers by kind of place in a ${trial.length}-place research trial`, bars));
console.log(series.map((s) => `${s.name}: ${s.v.join(' ')}`).join('\n'));
