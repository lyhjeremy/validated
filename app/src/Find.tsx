import { Component, lazy, type ReactNode, Suspense, useRef, useState } from 'react';
import { matchPlace, resolveTime } from '../../shared/engine/parse.ts';
import { type Answer, answer, type Option } from '../../shared/engine/rank.ts';
import { fromLocal, toLocal } from '../../shared/engine/time.ts';
import type { Destination } from '../../shared/schemas/index.ts';
import { canAsk, Mic, readSentence } from './ask.tsx';
import { calendarFile, type Car, clock, confidence, type Data, day, download, findPlaces, mapsLink, type Rules, sourcesFor, span, usd } from './lib.ts';

import type { Pin } from './MapView.tsx';

const MapView = lazy(() => import('./MapView.tsx'));
class MapGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? <p className="mapfail">The map is unavailable. Everything else still works.</p> : this.props.children; }
}

const SIZES = ['peek', 'half', 'full'] as const;
const STAYS = [60, 120, 180, 240];
const ACTIVITIES = [['shopping', 'Shopping'], ['dining', 'Eating'], ['movie', 'A movie'], ['groceries', 'Groceries'], ['entertainment', 'Fun']] as const;

export function Find({ data, rules, now, onPark }: { data: Data; rules: Rules; now: Date; onPark: (car: Car) => void }) {
  const [query, setQuery] = useState('');
  const [destinationId, setDestination] = useState<string | null>(null);
  const [stayMinutes, setStay] = useState(180);
  const [activity, setActivity] = useState<string | undefined>();
  const [visiting, setVisiting] = useState<string[]>([]);
  const [willSpend, setWillSpend] = useState(true);
  const [freeOnly, setFreeOnly] = useState(false);
  const [maxWalk, setMaxWalk] = useState(5);
  const [arrive, setArrive] = useState('');
  const [size, setSize] = useState<(typeof SIZES)[number]>('half');
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const step = (by: number) => setSize(SIZES[Math.max(0, Math.min(2, SIZES.indexOf(size) + by))] ?? 'half');

  const places = rules.destinations.filter((d) => d.kind === 'place');
  const place = places.find((p) => p.id === destinationId);
  const inside = rules.destinations.filter((d) => d.parentId === destinationId);
  const choose = (p: Destination) => { (document.activeElement as HTMLElement | null)?.blur(); setSize(window.innerHeight < 600 ? 'full' : 'half'); setDestination(p.id); setQuery(p.name); setVisiting([]); setActivity(undefined); };
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const turn = useRef(0);
  // A sentence fills the same controls the buttons do. What it leaves out stays as it was.
  const submit = async (sentence: string) => {
    const exact = places.find((p) => [p.name, ...p.aliases].some((n) => n.toLowerCase() === sentence.trim().toLowerCase()));
    const only = sentence.trim().split(/\s+/).length <= 3 && !/\d/.test(sentence) ? findPlaces(places, sentence) : [];
    const direct = exact ?? (only.length === 1 ? only[0] : undefined);
    const mine = ++turn.current;
    setMessage('');
    setReading(false);
    if (direct || !canAsk) { const first = direct ?? findPlaces(places, sentence)[0]; if (first) choose(first); return; }
    if (!sentence.trim()) return;
    setReading(true);
    const r = await readSentence(sentence);
    if (mine !== turn.current) return;
    setReading(false);
    const f = 'fields' in r ? r.fields : null;
    // If the reader is unavailable, still use a place named in the sentence.
    const id = matchPlace(f?.place ?? sentence, rules.destinations);
    const found = places.find((p) => p.id === id);
    if (found) choose(found);
    if (!f) { setMessage('problem' in r ? r.problem : ''); return; }
    if (f.stayMinutes) setStay(f.stayMinutes);
    if (f.activity) setActivity(f.activity);
    if (f.freeOnly) setFreeOnly(true);
    if (f.maxWalkMinutes) setMaxWalk(f.maxWalkMinutes);
    const at = f.arriveAt ? resolveTime(f.arriveAt, new Date(), 'future') : null;
    if (at) { const l = toLocal(at); setArrive(`${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`); }
    if (!found) setMessage(f.place ? `No checked parking for "${f.place}" yet. Pick a place below.` : 'Which place? Pick one below.');
    else if (!f.stayMinutes) setMessage('How long will you stay? Showing the length selected below.');
  };
  const match = /^(\d\d):(\d\d)$/.exec(arrive);
  const entry = match ? fromLocal({ ...toLocal(now), hour: Number(match[1]), minute: Number(match[2]) }) : now;
  const result = place ? answer(rules, { destinationId: place.id, stayMinutes, entry, activity, visiting, willSpend, maxWalkMinutes: maxWalk }) : null;

  const priceFor = (destinationId: string, minutes: number, trip: { activity?: string; visiting: string[] }) => {
    const r = answer(rules, { destinationId, stayMinutes: minutes, entry, activity: trip.activity, visiting: trip.visiting, willSpend, maxWalkMinutes: maxWalk });
    const best = [r.pick, ...r.backups].flatMap((o) => o ?? []).find((o) => !freeOnly || o.cents === 0);
    return best ? `${best.cents ? usd(best.cents) : 'Free'}${best.merchantId ? ' with validation' : ''}` : null;
  };

  const pins: Pin[] = [];
  if (place && result) {
    pins.push({ id: place.id, lat: place.lat, lng: place.lng, label: place.name, kind: 'place' });
    const add = (facilityId: string, label: string, kind: Pin['kind'], id: string) => {
      const at = rules.facilities.find((f) => f.id === facilityId)?.entrances[0];
      if (at && !pins.some((p) => p.lat === at.lat && p.lng === at.lng && p.kind !== 'place')) pins.push({ id, lat: at.lat, lng: at.lng, label, kind });
    };
    [result.pick, ...result.backups].forEach((o, i) => { if (o) add(o.facilityId, o.cents ? usd(o.cents) : 'Free', i ? 'other' : 'pick', `card-${o.facilityId}-${o.validationId}`); });
    for (const g of result.gray) add(g.facilityId, 'Gray area', 'gray', `card-${g.facilityId}`);
  }
  const select = (id: string) => { setSize('full'); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' })); };

  return (
    <div className="find">
      <div className="map"><MapGuard><Suspense fallback={<p className="mapfail">Loading the map</p>}><MapView pins={pins} onSelect={select} /></Suspense></MapGuard></div>
      <div className="panel">
      <div className={place ? 'search chosen' : 'search'}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(query); }}>
        <label htmlFor="where">Where are you going?</label>
        <input id="where" type="search" value={query} autoComplete="off" placeholder={canAsk ? 'Grove, 3 hours, dinner' : undefined} maxLength={300} onFocus={(e) => e.target.select()} onChange={(e) => { turn.current++; setReading(false); setQuery(e.target.value); setDestination(null); setMessage(''); }} />
        {canAsk && !place && (
          <p className="actions">
            <button type="submit" disabled={reading || !query.trim()}>{reading ? 'Reading' : 'Search'}</button>
            <Mic onText={(t) => { setQuery(t); void submit(t); }} onProblem={setMessage} />
          </p>
        )}
      </form>
      <p role="status">{message}</p>
      {!place && !query && <p className="meta">Or pick a place. Prices are the best we found for {span(stayMinutes)}.</p>}
      {!place && (
        <ul className="places" aria-label="Places with checked parking">
          {findPlaces(places, query).sort((a, b) => a.name.localeCompare(b.name)).map((p, i) => <li key={p.id}><button type="button" onClick={() => choose(p)}><span>{p.name}</span> {i < 30 && <b>{priceFor(p.id, stayMinutes, { visiting: [] }) ?? 'No price'}</b>}</button></li>)}
          {!findPlaces(places, query).length && <li>{canAsk && query.trim().split(/\s+/).length > 1 ? 'Press Search to read this.' : 'Not covered yet. Only the places listed here have checked parking rules.'}</li>}
        </ul>
      )}
      </div>
      {place && (
        <div className="sheet" data-size={size}>
          <button type="button" className="handle" aria-label={`Panel height: ${size}. Change height`}
            onClick={() => setSize(SIZES[(SIZES.indexOf(size) + 1) % 3] ?? 'half')}
            onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } }}
            onPointerDown={(e) => { setDragFrom(e.clientY); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerUp={(e) => { if (dragFrom !== null && Math.abs(e.clientY - dragFrom) > 30) { step(e.clientY < dragFrom ? 1 : -1); e.preventDefault(); } setDragFrom(null); }} />
          <Chips legend="How long?" options={STAYS.map((m) => [m, span(m), priceFor(place.id, m, { activity, visiting }) ?? 'No price'] as const)} value={stayMinutes} onPick={setStay} />
          {result && <Results then={<Chips legend="What for? (optional)" options={ACTIVITIES} value={activity} onPick={(a) => setActivity(a === activity ? undefined : a)} />} data={data} rules={rules} place={place} result={result} freeOnly={freeOnly} stayMinutes={stayMinutes} entry={entry} onPark={onPark} />}
          <details>
            <summary>More choices</summary>
            <LengthBox value={stayMinutes} onChange={setStay} />
            <label>Arriving at <input type="time" value={arrive} onChange={(e) => setArrive(e.target.value)} /></label>
            <label>Longest walk <select value={maxWalk} onChange={(e) => setMaxWalk(Number(e.target.value))}>{[3, 5, 8, 10].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
            <label><input type="checkbox" checked={willSpend} onChange={(e) => setWillSpend(e.target.checked)} /> I'd buy something to save on parking</label>
            <label><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> Free only</label>
            {inside.length > 0 && (
              <fieldset>
                <legend>Also visiting</legend>
                {inside.map((m) => <label key={m.id}><input type="checkbox" checked={visiting.includes(m.id)} onChange={(e) => setVisiting(e.target.checked ? [...visiting, m.id] : visiting.filter((x) => x !== m.id))} /> {m.name}</label>)}
              </fieldset>
            )}
          </details>
        </div>
      )}
      </div>
    </div>
  );
}

/** Holds what is being typed, so the box can be cleared and retyped. Only a sensible length is used. */
function LengthBox({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <label>Other length in minutes <input type="number" inputMode="numeric" min={1} max={1440} value={typed ?? value} onBlur={() => setTyped(null)}
    onChange={(e) => { setTyped(e.target.value); const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 1440) onChange(n); }} /></label>;
}

function Chips<T extends string | number>({ legend, options, value, onPick }: { legend: string; options: readonly (readonly [T, string, string?])[]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <fieldset className="chips">
      <legend>{legend}</legend>
      {options.map(([v, label, under]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{label}{under && <> <small>{under}</small></>}</button>)}
    </fieldset>
  );
}

function names(rules: Rules, o: { facilityId: string; merchantId?: string | null }) {
  return { facility: rules.facilities.find((f) => f.id === o.facilityId), merchant: rules.destinations.find((d) => d.id === o.merchantId) };
}

function priceLine(rules: Rules, o: Option) {
  const { merchant } = names(rules, o);
  const price = o.cents === 0 ? 'Free' : usd(o.cents);
  if (!merchant) return price;
  if (o.extraSpendCents) return `${price} if you spend ${usd(o.extraSpendCents)} at ${merchant.name}`;
  return `${price} with validation from ${merchant.name}`;
}

type CardProps = { data: Data; rules: Rules; place: Destination; entry: Date; stayMinutes: number; onPark: (car: Car) => void };

function Card({ data, rules, place, entry, stayMinutes, onPark, o, title }: CardProps & { o: Option; title: string }) {
  const { facility } = names(rules, o);
  const [note, setNote] = useState('');
  if (!facility) return null;
  const address = facility.entrances[0]?.address ?? facility.name;
  const link = mapsLink(`${address}, ${place.name}`);
  const validation = rules.validations.find((v) => v.rule.id === o.validationId)?.rule;
  const others = rules.validations.filter((v) => v.rule.facilityId === facility.id);
  const share = async () => {
    const text = `${facility.name}: ${priceLine(rules, o)}${o.leaveBy ? `. Leave by ${clock(o.leaveBy)}` : ''}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Validated', text, url: link });
      else { await navigator.clipboard.writeText(`${text}\n${link}`); setNote('Copied'); }
    } catch { /* the share sheet was closed */ }
  };
  return (
    <article className="card" id={`card-${o.facilityId}-${o.validationId}`}>
      <div className="head"><h2>{facility.name}</h2><span className="tag">{title}</span></div>
      <p className="price">{priceLine(rules, o)}</p>
      <p>For {span(stayMinutes)}, {o.walkMinutes} min walk</p>
      {o.leaveBy && <p className={o.trap ? 'warn' : undefined}>{o.trap ? `Leave by ${clock(o.leaveBy)} or you pay full price` : `Same price until ${clock(o.leaveBy)}`}</p>}
      {o.nearMiss && <p className="warn">{o.nearMiss.cents ? usd(o.nearMiss.cents) : 'Free'} if you drive out by {clock(o.nearMiss.exitBy)}. Be back at the car by {clock(o.nearMiss.backAtCarBy)}.</p>}
      {validation?.howTo && <p>{validation.howTo}</p>}
      {facility.kind === 'street' && <p>Check the sign for hours, sweeping and permits.</p>}
      <p className="actions">
        <a className="primary" href={link} target="_blank" rel="noreferrer">Directions</a>
        <button type="button" onClick={() => onPark({ facilityId: facility.id, destinationId: place.id, validationId: o.validationId, validated: false, entry: entry > new Date() ? new Date().toISOString() : entry.toISOString(), walkMinutes: o.walkMinutes, level: '', color: '', space: '', note: '' })}>I've parked</button>
      </p>
      <p className="meta">{confidence[o.label]}, {o.lastConfirmed ? `last confirmed ${day(o.lastConfirmed)}` : 'from a source with no date'}. {o.reason}.</p>
      <details>
        <summary>Share, copy or set a reminder</summary>
        <p className="actions">
          <button type="button" onClick={share}>Share</button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(address).then(() => setNote('Address copied'), () => setNote(address))}>Copy address</button>
          {o.leaveBy && <button type="button" onClick={() => download('leave-parking.ics', calendarFile(`Leave ${facility.name}`, o.leaveBy as Date))}>Remind me</button>}
        </p>
      </details>
      <p role="status">{note}</p>
      <details>
        <summary>Sources</summary>
        <ul>
          {sourcesFor(data, o.ruleIds).map((e) => (
            <li key={e.id}>{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}, {e.undated ? `no date, seen ${day(e.checkedOn)}` : day(e.observedOn)}{e.supports ? '' : ', disagrees'}: {e.summary}</li>
          ))}
        </ul>
      </details>
      {others.length > 0 && (
        <details>
          <summary>Who validates here</summary>
          <ul>{others.map(({ rule }) => <li key={rule.id}>{names(rules, { facilityId: facility.id, merchantId: rule.merchantId }).merchant?.name}: {rule.coveredTotalCents ? usd(rule.coveredTotalCents) : 'free'} up to {span(rule.coveredMinutes)}</li>)}</ul>
        </details>
      )}
    </article>
  );
}

function Results({ result, freeOnly, then, ...p }: CardProps & { result: Answer; freeOnly: boolean; then: ReactNode }) {
  const { rules } = p;
  const options = [result.pick, ...result.backups].flatMap((o) => o ?? []).filter((o) => !freeOnly || o.cents === 0);
  return (
    <section aria-live="polite">
      {options.slice(0, 1).map((o) => <Card key={`${o.facilityId}-${o.validationId}`} {...p} o={o} title="Best pick" />)}
      {!options.length && <p className="card">{freeOnly ? 'No free option we can confirm for this stay. Turn off Free only to see paid ones.' : 'No published price covers this stay. Try a shorter one.'}{result.removed.too_far ? ' A longer walk may show more.' : ''}</p>}
      {then}
      {options.slice(1).map((o) => <Card key={`${o.facilityId}-${o.validationId}`} {...p} o={o} title="Another option" />)}
      {result.shorter.map((s) => <p className="card" key={`${s.facilityId}-${s.validationId}`}>{names(rules, s).facility?.name}: {s.cents ? usd(s.cents) : 'free'} for a shorter stay, leaving by {clock(s.leaveBy)}.</p>)}
      {result.gray.map((g) => (
        <article className="card gray" key={g.facilityId} id={`card-${g.facilityId}`}>
          <div className="head"><h2>{names(rules, g).facility?.name}</h2><span className="tag">Gray area, low confidence</span></div>
          <p>Free for about {g.maxMinutes} minutes, leaving by {clock(g.leaveBy)}. Reported by the site owner; no published limit found. The lot is for store customers and you could be towed.</p>
        </article>
      ))}
    </section>
  );
}
