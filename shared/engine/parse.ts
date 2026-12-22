// Turns a model's reading of a sentence into fields the app can trust. A value the sentence does not support is dropped.
import { fromLocal, localDay, minutesBetween } from './time.ts';

export const ACTIVITIES = ['shopping', 'dining', 'movie', 'groceries', 'entertainment'] as const;
export const COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown'] as const;

export type Fields = {
  mode: 'find' | 'parked';
  place: string | null; stayMinutes: number | null; activity: (typeof ACTIVITIES)[number] | null; arriveAt: string | null;
  freeOnly: boolean; maxWalkMinutes: number | null;
  level: string | null; color: (typeof COLORS)[number] | null; space: string | null; enteredAt: string | null; minutesAgo: number | null;
};

const UNIT = /hour|hr|\d\s*h\b|min|hora|小时|小時|钟头|鐘頭|分钟|分鐘|半天/i;
const NUMBER = /\d|[一二两兩三四五六七八九十]|noon|midnight|mediod[ií]a/i;
const AGO = /ago|just|hace|acabo|前|刚|剛/i;
const FREE = /free|gratis|免费|免費|不要钱|不花钱/i;
const WALK = /walk|close|near|cam[ií]n|cerca|走|近/i;
const ALREADY_THERE = /\b(just |i )parked\b|\bgot here\b|\bcame in\b|\bpulled in\b|\bestacion[eé] |停在|停好了|进来的|進來的/i;
const COLOR_WORDS: Record<(typeof COLORS)[number], RegExp> = {
  Red: /\bred\b|rojo|roja|红|紅/i, Orange: /orange|naranja|anaranjad|橙|橘/i, Yellow: /yellow|amarill|黄|黃/i, Green: /green|verde|绿|綠/i,
  Blue: /blue|azul|蓝|藍/i, Purple: /purple|morad|p[uú]rpura|紫/i, Pink: /pink|rosa|粉/i, Brown: /brown|caf[eé]|marr[oó]n|棕/i,
};

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && !/^(null|none|unknown|n\/a)$/i.test(v.trim()) ? v.trim().slice(0, max) : null);
const whole = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null);
const squash = (s: string) => s.toLowerCase().replace(/[\s\-#.]/g, '');

export function cleanFields(raw: unknown, sentence: string): Fields {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const said = (v: string | null) => (v && squash(sentence).includes(squash(v)) ? v : null);
  const color = COLORS.find((c) => c.toLowerCase() === String(r.color ?? '').toLowerCase()) ?? null;
  return {
    mode: r.mode === 'parked' || ALREADY_THERE.test(sentence) ? 'parked' : 'find',
    place: text(r.place, 80),
    stayMinutes: UNIT.test(sentence) ? whole(r.stayMinutes, 1, 1440) : null,
    activity: ACTIVITIES.find((a) => a === r.activity) ?? null,
    arriveAt: NUMBER.test(sentence) ? text(r.arriveAt, 12) : null,
    freeOnly: r.freeOnly === true && FREE.test(sentence),
    maxWalkMinutes: WALK.test(sentence) ? whole(r.maxWalkMinutes, 1, 30) : null,
    level: said(text(r.level, 8)),
    color: color && COLOR_WORDS[color].test(sentence) ? color : null,
    space: said(text(r.space, 12)),
    enteredAt: NUMBER.test(sentence) ? text(r.enteredAt, 12) : null,
    minutesAgo: AGO.test(sentence) ? whole(r.minutesAgo, 0, 720) : null,
  };
}

/**
 * A spoken time such as "2:10" or "7pm" as an instant. Without am or pm, a past time is the latest one
 * that has happened and a future time is the next one to come. Null when it is not a time.
 */
export function resolveTime(said: string, now: Date, when: 'past' | 'future'): Date | null {
  // Speech to text often writes "210" or "1430" for a time.
  const spoken = said.replace(/(?<![\d:.])(\d{1,2})([0-5]\d)(?![\d:.])/, '$1:$2');
  const m = /^\D*?(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\D*$/i.exec(spoken);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (hour > 23 || minute > 59) return null;
  const half = m[3]?.[0]?.toLowerCase();
  const hours = half ? [(hour % 12) + (half === 'p' ? 12 : 0)] : hour >= 1 && hour <= 12 ? [hour % 12, (hour % 12) + 12] : [hour];
  const candidates = [-1, 0, 1].flatMap((shift) => hours.map((h) => fromLocal({ ...localDay(now, shift), hour: h, minute })));
  const offset = (d: Date) => minutesBetween(now, d);
  const fits = candidates.filter((d) => (when === 'past' ? offset(d) <= 0 : offset(d) >= -30)).sort((a, b) => Math.abs(offset(a)) - Math.abs(offset(b)));
  return fits[0] ?? null;
}

type Named = { id: string; name: string; kind: string; aliases: string[]; parentId?: string };
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(the|at|to)\b/g, ' ').replace(/\s+/g, ' ').trim();

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min((next[j - 1] ?? 0) + 1, (row[j] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The one covered place a phrase names, or null when none or several do. A shop counts as the place it is in. */
export function matchPlace(phrase: string, destinations: Named[]): string | null {
  const q = plain(phrase);
  if (!q) return null;
  const names = destinations.flatMap((d) => {
    const id = d.kind === 'place' ? d.id : d.kind === 'merchant' ? d.parentId : undefined;
    return id ? [d.name, ...d.aliases].map((n) => ({ id, name: plain(n) })).filter((n) => n.name) : [];
  });
  const within = (long: string, short: string) => ` ${long} `.includes(` ${short} `);
  const tiers = [
    names.filter((n) => n.name === q),
    names.filter((n) => within(q, n.name)).sort((a, b) => b.name.length - a.name.length).filter((n, _, all) => n.name.length === all[0]?.name.length),
    // Part of a name counts only when it is two words or more: "Hollywood" alone is a district, not Ovation Hollywood.
    names.filter((n) => q.includes(' ') && within(n.name, q)),
    names.filter((n) => q.length >= 4 && distance(q, n.name) <= (n.name.length >= 8 ? 2 : 1)),
  ];
  const ids = new Set(tiers.find((t) => t.length)?.map((n) => n.id));
  return ids.size === 1 ? ([...ids][0] ?? null) : null;
}
