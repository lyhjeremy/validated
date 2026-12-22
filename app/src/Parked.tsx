import { useState } from 'react';
import { entryFromClock, parkedStatus } from '../../shared/engine/parked.ts';
import { resolveTime } from '../../shared/engine/parse.ts';
import { addMinutes, rateAt } from '../../shared/engine/time.ts';
import { canAsk, Mic, readSentence } from './ask.tsx';
import { calendarFile, type Car, clock, download, mapsLink, type Rules, span, usd } from './lib.ts';

const COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown'];
const HEADLINE = { plenty: '', soon: 'Under 30 minutes left', walk: 'Start walking now', over: 'Time is up', no_limit: 'No end time published' } as const;

export function Parked({ rules, car, setCar, now }: { rules: Rules; car: Car | null; setCar: (c: Car | null) => void; now: Date }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const facility = car && rules.facilities.find((f) => f.id === car.facilityId);
  const [sentence, setSentence] = useState('');
  const [said, setSaid] = useState<Partial<Car>>({});
  const [message, setMessage] = useState('');
  const [cleared, setCleared] = useState<Car | null>(null);
  // "P2, blue, space 214, came in at 2:10". Before a garage is chosen, the details wait for it.
  const tell = async (words: string) => {
    if (!words.trim()) return;
    setMessage('Reading');
    const r = await readSentence(words);
    if (!('fields' in r)) { setMessage(r.problem); return; }
    const f = r.fields;
    const at = f.enteredAt ? resolveTime(f.enteredAt, new Date(), 'past') : f.minutesAgo !== null ? addMinutes(new Date(), -f.minutesAgo) : null;
    const found: Partial<Car> = { ...(f.level && { level: f.level }), ...(f.color && { color: f.color }), ...(f.space && { space: f.space }), ...(at && { entry: at.toISOString() }) };
    if (car && facility) setCar({ ...car, ...found }); else setSaid(found);
    setSentence('');
    setMessage(Object.keys(found).length ? (car ? 'Saved.' : 'Got it. Now pick the garage.') : 'No parking details found in that.');
  };
  const teller = canAsk && (
    <form onSubmit={(e) => { e.preventDefault(); void tell(sentence); }}>
      <label>Type or say where you parked <input value={sentence} maxLength={300} placeholder="P2, blue, space 214, came in at 2:10" onChange={(e) => setSentence(e.target.value)} /></label>
      <p className="actions"><button type="submit" disabled={!sentence.trim()}>Save details</button><Mic onText={(t) => void tell(t)} onProblem={setMessage} /></p>
      <p role="status">{message}</p>
    </form>
  );
  if (!car || !facility) {
    const places = rules.destinations.filter((d) => d.kind === 'place');
    return (
      <section className="card">
        {cleared && <p>Cleared. <button type="button" onClick={() => { setCar(cleared); setCleared(null); }}>Undo</button></p>}
        <h2>Where did you park?</h2>
        {teller}
        <ul className="places">
          {places.flatMap((p) => rules.facilities.filter((f) => f.kind !== 'street' && !f.grayArea && f.walkMinutes[p.id] !== undefined && f.serves[0] === p.id).map((f) => (
            <li key={f.id}><button type="button" onClick={() => setCar({ facilityId: f.id, destinationId: p.id, validationId: null, validated: false, entry: new Date().toISOString(), walkMinutes: f.walkMinutes[p.id] ?? 3, level: '', color: '', space: '', note: '', ...said })}>{f.name}</button></li>
          )))}
        </ul>
      </section>
    );
  }
  const entry = new Date(car.entry);
  const choices = rules.validations.filter((v) => v.rule.facilityId === facility.id).map((v) => v.rule);
  const validation = choices.find((v) => v.id === car.validationId) ?? null;
  const rate = rateAt(rules.rates.filter((r) => r.rule.facilityId === facility.id).map((r) => r.rule), entry);
  const limit = Math.min(...rules.limits.filter((l) => l.rule.facilityId === facility.id).flatMap((l) => l.rule.maxMinutes ?? []));
  // The clock may be a moment behind a car saved just now.
  const at = now < entry ? entry : now;
  const s = parkedStatus({ entry, now: at, walkMinutes: car.walkMinutes, rate, validation, ticketValidated: car.validated, limitMinutes: Number.isFinite(limit) ? limit : undefined });
  const update = (x: Partial<Car>) => setCar({ ...car, ...x });
  const setEntry = (d: Date) => { setError(''); setTyped(''); update({ entry: d.toISOString() }); };
  const merchant = (id: string) => rules.destinations.find((d) => d.id === id)?.name ?? id;

  return (
    <section className="card">
      <h2>{facility.name}</h2>
      <p className="countdown">{s.minutesLeft === null || s.state === 'over' ? HEADLINE[s.state] : `${span(s.minutesLeft)} left`}</p>
      {s.leaveBy && s.leaveBy > entry && <progress className={s.state} aria-label="Time used" max={s.leaveBy.getTime() - entry.getTime()} value={Math.min(at.getTime(), s.leaveBy.getTime()) - entry.getTime()} />}
      {s.state !== 'plenty' && s.state !== 'over' && s.minutesLeft !== null && <p className="warn">{HEADLINE[s.state]}</p>}
      {s.leaveBy && <p>Leave the garage by {clock(s.leaveBy)}</p>}
      {s.startWalkingBy && s.state !== 'over' && <p>Start walking back by {clock(s.startWalkingBy)}</p>}
      {s.state === 'over' && <p className="warn">The current price has ended. {s.priceNow === 'unknown' ? 'No price is published for this long.' : `The published price so far is ${usd(s.priceNow)}.`}</p>}
      <p>Entered {clock(entry)}, {span(s.minutesParked)} ago</p>
      {(car.level || car.color || car.space) && <p className="where">{[car.level, car.color, car.space && `Space ${car.space}`].filter(Boolean).join(', ')}</p>}
      {choices.length > 0 && (
        <>
          <label>Validation <select value={car.validationId ?? ''} onChange={(e) => update({ validationId: e.target.value || null, validated: false })}>
            <option value="">None</option>
            {choices.map((v) => <option key={v.id} value={v.id}>{merchant(v.merchantId)}, up to {span(v.coveredMinutes)}</option>)}
          </select></label>
          {validation && <label><input type="checkbox" checked={car.validated} onChange={(e) => update({ validated: e.target.checked })} /> Ticket validated</label>}
          {validation && !car.validated && <p className="warn">Not validated yet. {validation.howTo}</p>}
        </>
      )}
      <p className="actions">
        <a className="primary" href={mapsLink(facility.entrances[0]?.address ?? facility.name)} target="_blank" rel="noreferrer">Directions to car</a>
        {s.leaveBy && <button type="button" onClick={() => download('leave-parking.ics', calendarFile(`Leave ${facility.name}`, s.leaveBy as Date))}>Add reminder</button>}
        <button type="button" onClick={() => { setCleared(car); setSaid({}); setMessage(''); setCar(null); }}>I'm back</button>
      </p>
      <details>
        <summary>Note where the car is</summary>
        {teller}
        <label>Level <input value={car.level} maxLength={8} onChange={(e) => update({ level: e.target.value })} /></label>
        <label>Zone color <select value={car.color} onChange={(e) => update({ color: e.target.value })}><option value="">None</option>{COLORS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>Space <input value={car.space} maxLength={12} onChange={(e) => update({ space: e.target.value })} /></label>
        <label>Note <input value={car.note} maxLength={100} onChange={(e) => update({ note: e.target.value })} /></label>
      </details>
      <details>
        <summary>Fix the entry time</summary>
        <fieldset className="chips">
          <legend>When did you drive in?</legend>
          {[0, 5, 10].map((m) => <button key={m} type="button" onClick={() => setEntry(addMinutes(new Date(), -m))}>{m ? `${m} min ago` : 'Just now'}</button>)}
          <label>Time on the ticket <input type="time" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          <button type="button" onClick={() => { const d = entryFromClock(typed, new Date()); if (d) setEntry(d); else setError('That time is in the future or not a time.'); }}>Set</button>
        </fieldset>
        <p role="alert">{error}</p>
      </details>
    </section>
  );
}
