import { DAYS, type Limit, type Rate } from '../schemas/index.ts';

export const ZONE = 'America/Los_Angeles';
const MIN = 60_000;
export type Local = { year: number; month: number; day: number; hour: number; minute: number };

const fmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });

export function toLocal(at: Date): Local {
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { year: p.year ?? 0, month: p.month ?? 0, day: p.day ?? 0, hour: p.hour ?? 0, minute: p.minute ?? 0 };
}

/** Los Angeles wall time to an instant. A time skipped in spring moves forward an hour. */
export function fromLocal(l: Local): Date {
  const want = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute);
  const offset = (t: number) => {
    const x = toLocal(new Date(t));
    return Date.UTC(x.year, x.month - 1, x.day, x.hour, x.minute) - t;
  };
  const first = want - offset(want);
  const second = want - offset(first);
  return new Date(offset(second) === want - second ? second : Math.max(first, second));
}

export const addMinutes = (at: Date, m: number) => new Date(at.getTime() + m * MIN);
export const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / MIN;

const dayOf = (l: Pick<Local, 'year' | 'month' | 'day'>, shift = 0) => {
  const d = new Date(Date.UTC(l.year, l.month - 1, l.day + shift));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: DAYS[d.getUTCDay()] as (typeof DAYS)[number] };
};
const clock = (s: string) => ({ hour: Number(s.slice(0, 2)), minute: Number(s.slice(3)) });

type Windowed = { days: readonly string[]; startTime?: string | undefined; endTime?: string | undefined; weeksOfMonth?: number[] | undefined };

/** The rule's windows that touch [from, to). A window that ends at or before it starts runs past midnight. */
export function windows(rule: Windowed, from: Date, to: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  const first = toLocal(from);
  for (let i = -1; ; i++) {
    const d = dayOf(first, i);
    if (fromLocal({ ...d, hour: 0, minute: 0 }) >= to) break;
    if (!rule.days.includes(d.weekday)) continue;
    if (rule.weeksOfMonth && !rule.weeksOfMonth.includes(Math.ceil(d.day / 7))) continue;
    const start = fromLocal({ ...d, ...clock(rule.startTime ?? '00:00') });
    const wraps = !rule.endTime || rule.endTime <= (rule.startTime ?? '00:00');
    const end = fromLocal({ ...dayOf(d, wraps ? 1 : 0), ...clock(rule.endTime ?? '00:00') });
    if (start < to && end > from) out.push({ start, end });
  }
  return out;
}

/** The rate is set by the entry time, as garages do. */
export const rateAt = (rates: Rate[], entry: Date): Rate | null =>
  rates.find((r) => windows(r, entry, addMinutes(entry, 1)).length > 0) ?? null;

export type Legality = { legal: boolean; leaveBy: Date | null; reason?: Limit['kind'] };

/** Every minute has to be allowed. leaveBy is the first moment a limit starts or a time limit ends. */
export function legality(limits: Limit[], entry: Date, minutes: number): Legality {
  const exit = addMinutes(entry, minutes);
  let leaveBy: Date | null = null;
  let reason: Limit['kind'] | undefined;
  for (const l of limits) {
    for (const w of windows(l, entry, addMinutes(entry, Math.max(minutes, 1440)))) {
      const begins = w.start > entry ? w.start : entry;
      let stop = begins;
      if (l.kind === 'time_limit') {
        stop = addMinutes(begins, l.maxMinutes ?? 0);
        if (stop >= w.end) continue;
      }
      if (!leaveBy || stop < leaveBy) { leaveBy = stop; reason = l.kind; }
    }
  }
  return { legal: !leaveBy || exit <= leaveBy, leaveBy, ...(reason ? { reason } : {}) };
}

/** The calendar date some days before or after an instant's date. Clock changes make days 23 or 25 hours, so this steps from noon. */
export const localDay = (at: Date, days: number) => toLocal(addMinutes(fromLocal({ ...toLocal(at), hour: 12, minute: 0 }), days * 1440));
