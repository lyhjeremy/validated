import { z } from 'zod';

export type Place = { id: string; name: string; kind: string; city: string; lat: number; lng: number; address?: string; website?: string };

export const Report = z.object({
  status: z.enum(['published', 'no_reliable_info']),
  reason: z.string().default(''),
  sources: z.array(z.object({ url: z.url(), sourceType: z.enum(['official', 'press', 'directory']).catch('directory'), date: z.string().nullable().catch(null) })).default([]),
  // Kept loose here so one odd rule does not discard the rest; structured.ts checks each.
  rules: z.array(z.looseObject({ kind: z.string(), url: z.url(), quote: z.string() })).default([]),
});

// The busiest kinds of place come first.
const ORDER = ['mall', 'attraction', 'public_parking', 'museum', 'shopping_area', 'beach', 'stadium', 'airport', 'hospital', 'campus', 'theatre', 'cinema', 'department_store', 'marketplace', 'supermarket', 'hardware'];

/** A mix: one of each kind in turn, taking places that have a website first, spread across cities. */
export function pickTrial(places: Place[], count: number): Place[] {
  const queues = ORDER.map((kind) => {
    const all = places.filter((p) => p.kind === kind).sort((a, b) => Number(!!b.website) - Number(!!a.website) || a.id.localeCompare(b.id));
    const seen = new Map<string, number>();
    return all.map((p) => { const n = seen.get(p.city) ?? 0; seen.set(p.city, n + 1); return { p, n }; }).sort((a, b) => a.n - b.n).map((x) => x.p);
  });
  const picked: Place[] = [];
  for (let i = 0; picked.length < count && queues.some((q) => i < q.length); i++) for (const q of queues) { const p = q[i]; if (p && picked.length < count) picked.push(p); }
  return picked;
}

const loose = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{N}$']+/gu, ' ').trim();
/** ok: the words are on the page. missing: the page was read and they are not. unread: we could not read the page. */
export const checkQuote = (text: string | null, quote: string) => (text === null ? 'unread' : loose(quote).length >= 8 && loose(text).includes(loose(quote)) ? 'ok' : 'missing');
