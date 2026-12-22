import type { Publication } from '../../shared/engine/publish-area.ts';
import { toLocal } from '../../shared/engine/time.ts';
import type { AreaData, Destination, Evidence } from '../../shared/schemas/index.ts';

export type Data = { areas: AreaData[] };
export type Rules = Publication['rules'];

export const usd = (c: number) => (c % 100 ? `$${(c / 100).toFixed(2)}` : `$${c / 100}`);
const clockFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
export const clock = (d: Date, now = new Date()) => {
  const days = Math.round((Date.parse(today(d)) - Date.parse(today(now))) / 86_400_000);
  return `${clockFormat.format(d)}${days === 0 ? '' : days === 1 ? ' tomorrow' : days === -1 ? ' yesterday' : ` on ${day(today(d))}`}`;
};
export const today = (now: Date) => { const l = toLocal(now); return `${l.year}-${String(l.month).padStart(2, '0')}-${String(l.day).padStart(2, '0')}`; };
export const day = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(iso));
export const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);
export const confidence = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' } as const;

export const mapsLink = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

export function findPlaces(places: Destination[], query: string): Destination[] {
  const q = query.trim().toLowerCase();
  if (!q) return places;
  return places.filter((p) => [p.name, ...p.aliases].some((n) => n.toLowerCase().includes(q)));
}

export function sourcesFor(data: Data, ruleIds: string[]): Evidence[] {
  const wanted = new Set(data.areas.flatMap((a) => [...a.rates, ...a.validations, ...a.limits]).filter((r) => ruleIds.includes(r.id)).flatMap((r) => r.evidenceIds));
  const all = data.areas.flatMap((a) => a.evidence).filter((e) => wanted.has(e.id));
  return [...new Map(all.map((e) => [`${e.url}|${e.summary}`, e])).values()];
}

export function calendarFile(title: string, at: Date): string {
  const stamp = (d: Date) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  const text = title.replace(/([,;\\])/g, '\\$1');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Validated//EN', 'BEGIN:VEVENT', `UID:${stamp(at)}@validated`, `DTSTAMP:${stamp(at)}`, `DTSTART:${stamp(at)}`, 'DURATION:PT5M', `SUMMARY:${text}`, 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', `DESCRIPTION:${text}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Straight-line meters between two points. */
export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

/** Unchecked lots from OpenStreetMap: latitude, longitude, name, address, g(arage) or l(ot), free, customers or blank. */
export type Lot = [number, number, string, string, 'g' | 'l', '' | 'free' | 'customers'];

/** Asks the phone where it is. Null when refused or unavailable. */
export const locate = () => new Promise<GeolocationPosition | null>((done) => {
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition(done, () => done(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 });
});

/** The saved car. It stays in this browser only. */
export type Car = { facilityId: string; destinationId: string; validationId: string | null; validated: boolean; entry: string; walkMinutes: number; level: string; color: string; space: string; note: string;
  /** Where the phone was when the car was saved, and how far off that may be, in meters. */
  lat?: number; lng?: number; accuracy?: number; photo?: string;
  /** For a lot with no checked rules (facilityId is empty): its name and the time the driver chose. */
  label?: string; backBy?: string; remind?: boolean };
const KEY = 'validated.car';
export function loadCar(): Car | null {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Car | null; // A damaged or impossible record is ignored. A few minutes ahead is allowed for a changed device clock.
    const ok = c && typeof c.facilityId === 'string' && typeof c.walkMinutes === 'number' && Date.parse(c.entry) <= Date.now() + 300_000;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    return ok ? { ...c, level: text(c.level), color: text(c.color), space: text(c.space), note: text(c.note), photo: text(c.photo).startsWith('data:image/') ? c.photo : '', label: text(c.label), lat: Number.isFinite(c.lat) && Number.isFinite(c.lng) ? c.lat : undefined, lng: Number.isFinite(c.lat) && Number.isFinite(c.lng) ? c.lng : undefined } : null; } catch { return null; }
}
export function saveCar(car: Car | null) {
  try { if (car) localStorage.setItem(KEY, JSON.stringify(car)); else localStorage.removeItem(KEY); } catch { /* private mode: the car lasts until the page closes */ }
}
