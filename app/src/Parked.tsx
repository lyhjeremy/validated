import { Suspense, useEffect, useState } from 'react';
import { entryFromClock, parkedStatus } from '../../shared/engine/parked.ts';
import { resolveTime } from '../../shared/engine/parse.ts';
import { addMinutes, rateAt } from '../../shared/engine/time.ts';
import { canAsk, Mic, readSentence } from './ask.tsx';
import { MapGuard, MapView } from './Find.tsx';
import { calendarFile, type Car, clock, download, locate, mapsLink, type Rules, span, usd } from './lib.ts';
import { allowPush, cancelPush, canPush, needsHomeScreen, schedulePush } from './push.ts';

const COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown'];
const HEADLINE = { plenty: '', soon: 'Under 30 minutes left', walk: 'Start walking now', over: 'Time is up', no_limit: 'No end time published' } as const;

export function Parked({ rules, car, setCar, park, now }: { rules: Rules; car: Car | null; setCar: (c: Car | null) => void; park: (c: Car) => void; now: Date }) {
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
  const blank = (facilityId: string, destinationId: string, walkMinutes: number): Car => ({ facilityId, destinationId, validationId: null, validated: false, entry: new Date().toISOString(), walkMinutes, level: '', color: '', space: '', note: '', ...said });
  const leave = () => { if (!car) return; void cancelPush(); setCleared({ ...car, remind: false }); setSaid({}); setMessage(''); setCar(null); };
  if (car && !car.facilityId) return <Anywhere car={car} setCar={setCar} leave={leave} now={now} />;
  if (!car || !facility) {
    const places = rules.destinations.filter((d) => d.kind === 'place');
    return (
      <section className="card">
        {cleared && <p>Cleared. <button type="button" onClick={() => { setCar(cleared); setCleared(null); }}>Undo</button></p>}
        <h2>Where did you park?</h2>
        <p className="actions"><button type="button" className="primary" disabled={message === 'Finding you'} onClick={() => { setMessage('Finding you'); void locate().then((p) => { if (!p) { setMessage('Location is off or unavailable. Pick a garage below.'); return; } setMessage(''); setCar({ ...blank('', '', 3), label: 'My car', lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }); }); }}>Save where I am</button></p>
        {!teller && <p role="status">{message}</p>}
        {teller}
        <ul className="places">
          {places.flatMap((p) => rules.facilities.filter((f) => f.kind !== 'street' && !f.grayArea && f.walkMinutes[p.id] !== undefined && f.serves[0] === p.id).map((f) => (
            <li key={f.id}><button type="button" onClick={() => park(blank(f.id, p.id, f.walkMinutes[p.id] ?? 3))}>{f.name}</button></li>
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
      <Reminders car={car} update={update} walkBy={s.state === 'over' ? null : s.startWalkingBy} name={facility.name} />
      <p className="actions"><button type="button" onClick={leave}>I'm back</button></p>
      <SpotBox car={car} update={update} fallback={facility.entrances[0]?.address ?? facility.name} />
      {teller && <details><summary>Say or type where the car is</summary>{teller}</details>}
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

/** Where the car is: the saved GPS point on a map, the spot number and a photo. */
function SpotBox({ car, update, fallback }: { car: Car; update: (x: Partial<Car>) => void; fallback: string }) {
  const [note, setNote] = useState('');
  const here = car.lat !== undefined && car.lng !== undefined;
  const save = () => { setNote('Finding you'); void locate().then((p) => { if (!p) { setNote('Location is off or unavailable.'); return; } setNote(''); update({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }); }); };
  // The photo is shrunk so it fits in the browser's storage.
  const photo = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 900 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      update({ photo: canvas.toDataURL('image/jpeg', 0.6) });
    } catch { setNote('That picture could not be read.'); }
  };
  return (
    <section className="spot">
      <h3>Your car</h3>
      {here && <div className="minimap"><MapGuard><Suspense fallback={<p>Loading the map</p>}><MapView small pins={[{ id: 'car', lat: car.lat as number, lng: car.lng as number, label: 'Car', kind: 'car' }]} /></Suspense></MapGuard></div>}
      <p className="meta">{here ? `Location saved, within about ${car.accuracy ?? '?'} m. Inside a garage it can be far off, so note the spot too.` : 'No location saved.'}</p>
      <p className="actions">
        <a href={mapsLink(here ? `${car.lat},${car.lng}` : fallback)} target="_blank" rel="noreferrer" className="primary">Directions to car</a>
        <button type="button" onClick={save}>{here ? 'Update location' : 'Save location'}</button>
      </p>
      <p role="status">{note}</p>
      {(car.level || car.color || car.space) && <p className="where">{[car.level, car.color, car.space && `Space ${car.space}`].filter(Boolean).join(', ')}</p>}
      <div className="three">
        <label>Level <input value={car.level} maxLength={8} onChange={(e) => update({ level: e.target.value })} /></label>
        <label>Space <input value={car.space} maxLength={12} onChange={(e) => update({ space: e.target.value })} /></label>
        <label>Zone color <select value={car.color} onChange={(e) => update({ color: e.target.value })}><option value="">None</option>{COLORS.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <label>Note <input value={car.note} maxLength={100} onChange={(e) => update({ note: e.target.value })} /></label>
      <label>Photo of the spot <input type="file" accept="image/*" capture="environment" onChange={(e) => void photo(e.target.files?.[0])} /></label>
      {car.photo && <><img className="photo" src={car.photo} alt="Where the car is parked" /><button type="button" onClick={() => update({ photo: '' })}>Remove photo</button></>}
    </section>
  );
}

/** A lot with no checked rules: the driver says when to be back. */
function Anywhere({ car, setCar, leave, now }: { car: Car; setCar: (c: Car) => void; leave: () => void; now: Date }) {
  const update = (x: Partial<Car>) => setCar({ ...car, ...x });
  const back = car.backBy ? new Date(car.backBy) : null;
  const left = back ? Math.ceil((back.getTime() - now.getTime()) / 60_000) : null;
  const parked = Math.max(0, Math.floor((now.getTime() - Date.parse(car.entry)) / 60_000));
  return (
    <section className="card">
      <h2>{car.label || 'My car'}</h2>
      <p className="countdown">{left === null ? `Parked ${parked ? span(parked) : 'just now'}` : left > 0 ? `${span(left)} left` : 'Time is up'}</p>
      <p>No checked price or time limit here. Check the signs, then set when to be back.</p>
      <fieldset className="chips">
        <legend>Be back in</legend>
        {[60, 120, 180, 240].map((m) => <button key={m} type="button" onClick={() => update({ backBy: new Date(Date.parse(car.entry) + m * 60_000).toISOString() })}>{span(m)}</button>)}
      </fieldset>
      <Reminders car={car} update={update} walkBy={back && left !== null && left > 0 ? new Date(back.getTime() - car.walkMinutes * 60_000) : null} name={car.label ?? 'Your car'} />
      <p className="actions"><button type="button" onClick={leave}>I'm back</button></p>
      {back && <p>Be back by {clock(back)}.</p>}
      <SpotBox car={car} update={update} fallback={car.label ?? ''} />
    </section>
  );
}

/** A notification 15 minutes before it is time to walk back, and at that time. The calendar is the backup. */
function Reminders({ car, update, walkBy, name }: { car: Car; update: (x: Partial<Car>) => void; walkBy: Date | null; name: string }) {
  const [note, setNote] = useState('');
  const at = walkBy?.getTime() ?? null;
  // A new time (validated, a different entry) moves the reminder with it.
  useEffect(() => {
    if (!car.remind || at === null) return;
    void schedulePush(new Date(at), name).then((ok) => setNote(ok ? '' : 'The reminder could not be saved. Check your signal, or add the calendar alert.'));
  }, [car.remind, at, name]);
  if (!walkBy) return null;
  const turnOn = async () => { setNote('Setting up'); const problem = await allowPush(); setNote(problem); if (!problem) update({ remind: true }); };
  return (
    <div className="remind">
      <p className="actions">
        {canPush() && <button type="button" className={car.remind ? undefined : 'primary'} aria-pressed={Boolean(car.remind)} onClick={() => { if (car.remind) { update({ remind: false }); void cancelPush(); } else void turnOn(); }}>{car.remind ? 'Reminder on' : 'Remind me'}</button>}
        <button type="button" onClick={() => download('leave-parking.ics', calendarFile(`Walk back to your car at ${name}`, walkBy))}>Add to calendar</button>
      </p>
      {car.remind && <p className="meta">You'll be notified 15 minutes before {clock(walkBy)}, and again then.</p>}
      {needsHomeScreen() && <p className="meta">For notifications on iPhone: tap Share, then Add to Home Screen, and open Validated from there.</p>}
      <p role="status">{note}</p>
    </div>
  );
}
