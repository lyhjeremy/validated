#!/usr/bin/env python3
"""Builds data/places.yaml: places in LA County likely to have visitor parking, from OpenStreetMap.
Usage: python3 -I scripts/sweep/list.py <cache-dir>   (downloads are kept there and reused)"""
import json, pathlib, sys, time, urllib.parse, urllib.request

cache = pathlib.Path(sys.argv[1]); cache.mkdir(parents=True, exist_ok=True)
AREA = 'area["name"="Los Angeles County"]["admin_level"="6"]["boundary"="administrative"]->.a;'
KINDS = {
    'mall': ['["shop"="mall"]'], 'shopping_area': ['["landuse"="retail"]["name"]'], 'department_store': ['["shop"="department_store"]'],
    'supermarket': ['["shop"="supermarket"]'], 'hardware': ['["shop"="doityourself"]'], 'marketplace': ['["amenity"="marketplace"]'],
    'public_parking': ['["amenity"="parking"]["name"]["access"!~"private|no|permit|customers"]'], 'museum': ['["tourism"="museum"]'],
    'attraction': ['["tourism"~"^(attraction|theme_park|zoo|aquarium)$"]'], 'stadium': ['["leisure"="stadium"]'], 'theatre': ['["amenity"="theatre"]'],
    'cinema': ['["amenity"="cinema"]'], 'hospital': ['["amenity"="hospital"]'], 'campus': ['["amenity"~"^(university|college)$"]'],
    'airport': ['["aeroway"="aerodrome"]'], 'beach': ['["natural"="beach"]'],
}

def overpass(name, query):
    f = cache / f'{name}.json'
    if f.exists():
        return json.loads(f.read_text())
    data = urllib.parse.urlencode({'data': query}).encode()
    for attempt in range(6):
        try:
            req = urllib.request.Request('https://overpass-api.de/api/interpreter', data=data, headers={'User-Agent': 'validated-research/0.1'})
            body = urllib.request.urlopen(req, timeout=300).read().decode()
            out = json.loads(body)
            f.write_text(body)
            time.sleep(10)
            return out
        except Exception as e:
            print(f'{name}: {e}; waiting', file=sys.stderr)
            time.sleep(30 * (attempt + 1))
    sys.exit(f'{name}: Overpass did not answer')

def rings(ways):
    """Joins boundary ways into closed rings."""
    ways = [w[:] for w in ways]
    out = []
    while ways:
        ring = ways.pop()
        while ring[0] != ring[-1]:
            for i, w in enumerate(ways):
                if w[0] == ring[-1]: ring += w[1:]
                elif w[-1] == ring[-1]: ring += w[::-1][1:]
                else: continue
                ways.pop(i); break
            else:
                break
        out.append(ring)
    return out

def inside(lat, lng, polys):
    hit = False
    for r in polys:
        for (y1, x1), (y2, x2) in zip(r, r[1:]):
            if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                hit = not hit
    return hit

cities = []
for rel in overpass('cities', f'[out:json][timeout:240];{AREA}relation(area.a)["boundary"="administrative"]["admin_level"="8"];out geom;')['elements']:
    ways = [[(p['lat'], p['lon']) for p in m['geometry']] for m in rel.get('members', []) if m.get('type') == 'way' and m.get('role') in ('outer', 'inner') and m.get('geometry')]
    cities.append((rel['tags']['name'], rings(ways)))

selectors = ''.join(f'nwr{s}(area.a);' for v in KINDS.values() for s in v)
elements = overpass('places', f'[out:json][timeout:280];{AREA}({selectors});out center tags;')['elements']

def kind_of(t):
    checks = [('mall', t.get('shop') == 'mall'), ('airport', t.get('aeroway') == 'aerodrome'), ('stadium', t.get('leisure') == 'stadium'), ('hospital', t.get('amenity') == 'hospital'),
              ('campus', t.get('amenity') in ('university', 'college')), ('museum', t.get('tourism') == 'museum'), ('attraction', t.get('tourism') in ('attraction', 'theme_park', 'zoo', 'aquarium')),
              ('theatre', t.get('amenity') == 'theatre'), ('cinema', t.get('amenity') == 'cinema'), ('beach', t.get('natural') == 'beach'), ('department_store', t.get('shop') == 'department_store'),
              ('supermarket', t.get('shop') == 'supermarket'), ('hardware', t.get('shop') == 'doityourself'), ('marketplace', t.get('amenity') == 'marketplace'),
              ('public_parking', t.get('amenity') == 'parking'), ('shopping_area', t.get('landuse') == 'retail')]
    return next((k for k, ok in checks if ok), None)

places, seen = [], set()
for e in elements:
    t = e.get('tags', {}); name = t.get('name'); kind = kind_of(t)
    c = e.get('center') or e
    # Unnamed plaques and curiosities are tagged as attractions; keep the ones big enough to have a site.
    if kind == 'attraction' and not (t.get('website') or t.get('wikidata')):
        continue
    if not name or not kind or 'lat' not in c:
        continue
    key = (name.lower(), round(c['lat'], 3), round(c['lon'], 3))
    if key in seen:
        continue
    seen.add(key)
    city = next((n for n, p in cities if inside(c['lat'], c['lon'], p)), 'Unincorporated')
    address = ' '.join(x for x in [t.get('addr:housenumber'), t.get('addr:street')] if x)
    places.append({'id': f"{e['type'][0]}{e['id']}", 'name': name, 'kind': kind, 'city': city, 'lat': round(c['lat'], 5), 'lng': round(c['lon'], 5), **({'address': address} if address else {}), **({'website': t['website']} if t.get('website') else {})})

places.sort(key=lambda p: (p['city'], p['kind'], p['name']))
# One JSON object per line is valid YAML and diffs cleanly.
pathlib.Path('data/places.yaml').write_text('# Built by scripts/sweep/list.py from OpenStreetMap (ODbL). Not yet checked against city or mall directories.\n' + ''.join(f'- {json.dumps(p, ensure_ascii=False)}\n' for p in places))
by = lambda k: sorted({p[k] for p in places})
print(f'{len(places)} places, {len(cities)} city boundaries, {len(by("city"))} cities with places')
for k in by('kind'):
    print(f'  {k}: {sum(p["kind"] == k for p in places)}')
