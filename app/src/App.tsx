import { useEffect, useMemo, useState } from 'react';
import { publishAreas } from '../../shared/engine/publish-area.ts';
import { loadParkingData } from './ask.tsx';
import { Find } from './Find.tsx';
import { type Car, type Data, loadCar, locate, meters, saveCar, span, today } from './lib.ts';
import { Parked } from './Parked.tsx';

export function useNow(everyMs = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [everyMs]);
  return now;
}

export function App() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [car, setCarState] = useState<Car | null>(loadCar);
  const [tab, setTab] = useState<'find' | 'parked' | 'about'>(car ? 'parked' : 'find');
  const now = useNow();
  const date = today(now);
  const rules = useMemo(() => data && publishAreas(data.areas, date).rules, [data, date]);
  const setCar = (c: Car | null) => { saveCar(c); setCarState(c); };

  // Saving a car also notes where the phone is, unless the phone is clearly somewhere else.
  const park = (c: Car) => {
    setCar(c);
    setTab('parked');
    const at = data?.areas.flatMap((a) => a.facilities).find((f) => f.id === c.facilityId)?.entrances[0];
    void locate().then((p) => {
      const saved = loadCar();
      if (!p || (saved && saved.entry !== c.entry)) return;
      const here = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
      if (at && meters(here, at) > 800) return;
      setCarState((now) => { if (!now || now.entry !== c.entry) return now; const next = { ...now, ...here }; saveCar(next); return next; });
    });
  };

  useEffect(() => {
    const sync = () => setCarState(loadCar());
    addEventListener('storage', sync);
    return () => removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    loadParkingData<Data>().then(setData).catch(() => setFailed(true));
  }, []);

  const parkedFor = car ? Math.max(0, Math.floor((now.getTime() - Date.parse(car.entry)) / 60_000)) : 0;
  const parkedLabel = !car ? 'Parked' : parkedFor ? `Parked ${span(parkedFor)}` : 'Parked now';
  return (
    <>
      <header className={tab === 'find' ? 'over-map' : undefined}>
        <h1>Validated</h1>
        <p>Park free. Leave on time.</p>
      </header>
      <main>
        {failed && <p role="alert">The parking data did not load. Reload to try again.</p>}
        {!failed && !rules && <p>Loading</p>}
        {rules && data && (
          <>
            <div hidden={tab !== 'find'}><Find data={data} rules={rules} now={now} onPark={park} /></div>
            {tab === 'parked' && <Parked rules={rules} car={car} setCar={setCar} park={park} now={now} />}
            {tab === 'about' && <About />}
          </>
        )}
      </main>
      <nav>
        {(['find', 'parked', 'about'] as const).map((t) => (
          <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
            {t === 'find' ? 'Find' : t === 'parked' ? parkedLabel : 'About'}
          </button>
        ))}
      </nav>
    </>
  );
}

function About() {
  return (
    <section className="card">
      <h2>About</h2>
      <p>Validated covers parking in Los Angeles County. Prices and rules come from public pages, each with its source and date. Coverage is still small.</p>
      <p>Posted signs and the garage's own prices always win. Street meters are shown with their city rate and time limit; hours, sweeping and permits are not included, so check the sign.</p>
      <h3>Privacy</h3>
      <p>There is no account, no tracking and no analytics. A saved car stays in this browser until you clear it. If you type a sentence or record one, it goes to this project's own server, where Cloudflare's AI reads it. It is not stored or logged by the app. An address you search for is looked up with OpenStreetMap's search service, through the same server.</p>
      <p>Your location is used to center the map and to save where you parked, if you allow it. It stays in this browser, with any photo of your spot. If you turn on reminders, this project's server keeps your browser's notification address and the two times until they have rung.</p>
      <p>Meter data: City of Los Angeles, LADOT. Coordinates, lots and address search: OpenStreetMap contributors. Fonts: Anybody, Archivo and Archivo Narrow, under the SIL Open Font License.</p>
    </section>
  );
}
