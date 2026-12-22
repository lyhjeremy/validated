// Scores the sentence reader against tests/parse-examples.json through a running Worker.
// Usage: npx tsx scripts/eval-parse.ts [http://localhost:8787]
// "Wrong" is a value that differs from what was said (the dangerous kind). "Missed" is a value left empty, which the form asks for.
import { readFileSync } from 'node:fs';
import { matchPlace, resolveTime, type Fields } from '../shared/engine/parse.ts';
import { toLocal } from '../shared/engine/time.ts';

const base = process.argv[2] ?? 'http://localhost:8787';
const data = JSON.parse(readFileSync('app/public/data.json', 'utf8')) as { areas: { destinations: Parameters<typeof matchPlace>[1] }[] };
const places = data.areas.flatMap((a) => a.destinations);
const examples = JSON.parse(readFileSync('tests/parse-examples.json', 'utf8')) as [string, Record<string, unknown>][];
const now = new Date('2026-12-22T22:20:00Z');
const hhmm = (said: string | null, when: 'past' | 'future') => { const d = said ? resolveTime(said, now, when) : null; if (!d) return null; const l = toLocal(d); return `${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`; };
const REQUIRED = ['mode', 'place', 'stayMinutes', 'enteredAt', 'minutesAgo'];

let right = 0, safe = 0, failures = 0;
for (const [sentence, expected] of examples) {
  const res = await fetch(`${base}/api/parse`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': `eval-${right}-${safe}-${failures}-${Math.random()}` }, body: JSON.stringify({ text: sentence }) });
  const body = (await res.json()) as { fields?: Fields; error?: string };
  if (!body.fields) { failures++; console.log(`ERROR ${body.error}  ${sentence}`); if (body.error === 'slow_down') break; continue; }
  const f = body.fields;
  const got: Record<string, unknown> = { ...f, place: f.place ? matchPlace(f.place, places) : null, arriveAt: hhmm(f.arriveAt, 'future'), enteredAt: hhmm(f.enteredAt, 'past') };
  const want: Record<string, unknown> = { mode: 'find', place: null, stayMinutes: null, activity: null, arriveAt: null, freeOnly: false, maxWalkMinutes: null, level: null, color: null, space: null, enteredAt: null, minutesAgo: null, ...expected };
  const same = (k: string) => String(got[k]).toLowerCase() === String(want[k]).toLowerCase();
  // In a parked sentence "just parked" and no time at all lead to the same screen.
  const off = Object.keys(want).filter((k) => !same(k) && !(k === 'minutesAgo' && !got[k] && !want[k]));
  const empty = (v: unknown) => v === null || v === false;
  const wrong = off.filter((k) => !empty(got[k]) && REQUIRED.includes(k));
  if (!off.length) right++;
  if (!wrong.length) safe++;
  if (off.length) console.log(`${wrong.length ? 'WRONG' : 'partial'}  ${sentence}\n    ${off.map((k) => `${k}: ${got[k]} (want ${want[k]})`).join(', ')}`);
}
console.log(`\n${right}/${examples.length} fully right, ${safe}/${examples.length} with no wrong required field, ${failures} errors`);
