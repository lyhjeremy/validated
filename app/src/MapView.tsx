import { layers, namedFlavor } from '@protomaps/basemaps';
import * as maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';

export type Pin = { id: string; lat: number; lng: number; label: string; kind: 'pick' | 'other' | 'gray' | 'place' | 'car'; title?: string };

maplibregl.setWorkerUrl(workerUrl);
maplibregl.addProtocol('pmtiles', new Protocol().tile);

/** The base map in the app's own colors, read from the tokens. */
function themed(mode: 'light' | 'dark') {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(`--map-${name}`).trim();
  const flavor = namedFlavor(mode);
  const set = (keys: (keyof typeof flavor)[], name: string) => { const value = token(name); if (value) for (const k of keys) Object.assign(flavor, { [k]: value }); };
  set(['background', 'earth'], 'land');
  set(['hospital', 'industrial', 'school', 'pedestrian', 'aerodrome', 'military'], 'block');
  set(['park_a', 'park_b', 'wood_a', 'wood_b', 'scrub_a', 'scrub_b', 'zoo'], 'park');
  set(['water'], 'water');
  set(['buildings', 'pier'], 'building');
  set(['highway', 'major', 'minor_a', 'minor_b', 'minor_service', 'link', 'other', 'bridges_highway', 'bridges_major', 'bridges_minor', 'bridges_link', 'bridges_other'], 'road');
  set(['minor_casing', 'minor_service_casing', 'link_casing', 'major_casing_early', 'major_casing_late', 'highway_casing_early', 'highway_casing_late'], 'road-edge');
  set(['roads_label_minor', 'roads_label_major', 'address_label', 'subplace_label', 'city_label'], 'label');
  set(['roads_label_minor_halo', 'roads_label_major_halo', 'address_label_halo', 'subplace_label_halo', 'city_label_halo'], 'halo');
  return flavor;
}

/** The county map, from files on our own site. */
export default function MapView({ pins, onSelect, onHere, around, small }: { pins: Pin[]; onSelect?: (id: string) => void; onHere?: (at: { lat: number; lng: number }) => void; around?: boolean; small?: boolean }) {
  const here = useRef(onHere);
  here.current = onHere;
  const locate = Boolean(onHere);
  const box = useRef<HTMLElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const root = `${location.origin}${import.meta.env.BASE_URL}map`;
    const flavor = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    try {
      map.current = new maplibregl.Map({
        container: box.current, center: [-118.33, 34.07], zoom: 10.5, maxBounds: [[-119.3, 33.1], [-117.3, 35.0]],
        attributionControl: { compact: true },
        style: {
          version: 8, glyphs: `${root}/fonts/{fontstack}/{range}.pbf`, sprite: `${root}/sprites/${flavor}`,
          sources: { protomaps: { type: 'vector', url: `pmtiles://${root}/la.pmtiles`, attribution: '© OpenStreetMap, Protomaps' } },
          layers: layers('protomaps', themed(flavor), { lang: 'en' }),
        },
      });
      if (locate) {
        const control = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 14 }, trackUserLocation: true });
        control.on('geolocate', (e) => { const c = (e as unknown as GeolocationPosition).coords; here.current?.({ lat: c.latitude, lng: c.longitude }); });
        map.current.addControl(control, 'top-right');
        // Ask once the map is up, so it opens around the driver.
        map.current.once('load', () => control.trigger());
      }
    } catch { setFailed(true); return; }
    // A missing map file means no map at all. A missing glyph or tile is not worth a message.
    map.current.on('error', (e) => { if ('sourceId' in e && !map.current?.isSourceLoaded('protomaps') && /pmtiles|header|magic|fetch|status/i.test(e.error.message)) setFailed(true); });
    return () => { map.current?.remove(); map.current = null; };
  }, [locate]);

  const key = JSON.stringify(pins);
  useEffect(() => {
    const m = map.current;
    const list = JSON.parse(key) as Pin[];
    if (!m || !list.length) return;
    const markers = list.map((p) => {
      const el = document.createElement(p.kind === 'place' ? 'div' : 'button');
      el.className = `pin ${p.kind}`;
      el.textContent = p.label;
      if (p.title) { el.title = p.title; el.setAttribute('aria-label', `${p.title}, ${p.label}`); }
      if (el instanceof HTMLButtonElement) { el.type = 'button'; el.addEventListener('click', () => select.current?.(p.id)); }
      return new maplibregl.Marker({ element: el, anchor: p.kind === 'place' ? 'center' : 'bottom' }).setLngLat([p.lng, p.lat]).addTo(m);
    });
    const bounds = list.reduce((b, p) => b.extend([p.lng, p.lat]), new maplibregl.LngLatBounds());
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    // Keep the pins clear of the search box above and the sheet below on a phone.
    const padding = small ? 20 : w < 700 ? { top: Math.min(120, h * 0.18), bottom: h * 0.66, left: 64, right: 64 } : { top: 60, bottom: 60, left: 60, right: 60 };
    if (!around && w > 0 && h > 0) m.fitBounds(bounds, { padding, maxZoom: 16, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches });
    return () => { for (const x of markers) x.remove(); };
  }, [key, small, around]);

  return <>
    <section ref={box} className="mapbox" aria-label="Map of parking choices" />
    {failed && <p className="mapfail">The map is unavailable. Everything else still works.</p>}
  </>;
}
