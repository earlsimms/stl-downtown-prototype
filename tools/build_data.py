#!/usr/bin/env python3
"""Convert raw Overpass JSON (data/osm-raw.json) into compact data/stl-downtown.json.
Coordinates are local meters: x = east, z = south, origin at the Gateway Arch."""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LAT0, LON0 = 38.624691, -90.184776  # Gateway Arch
BBOX = [38.6185, -90.2035, 38.6315, -90.1815]
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110960

def proj(lat, lon):
    return (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))

def ring_from_geom(g):
    pts = [proj(p['lat'], p['lon']) for p in g if p]
    out = []
    for p in pts:
        if not out or out[-1] != p:
            out.append(p)
    if len(out) > 1 and out[0] == out[-1]:
        out = out[:-1]
    return out

def area(r):
    return abs(sum(r[i][0] * r[i-1][1] - r[i-1][0] * r[i][1] for i in range(len(r)))) / 2

def stitch(members, role):
    segs = [[(p['lat'], p['lon']) for p in m.get('geometry', []) if p] for m in members if m.get('role', 'outer') == role or (role == 'outer' and m.get('role') == '')]
    segs = [s for s in segs if len(s) >= 2]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]: cur = cur + s[1:]
                elif s[-1] == cur[-1]: cur = cur + s[::-1][1:]
                elif s[-1] == cur[0]: cur = s[:-1] + cur
                elif s[0] == cur[0]: cur = s[::-1][:-1] + cur
                else: continue
                segs.pop(i); changed = True; break
        if len(cur) >= 4:
            rings.append(ring_from_geom([{'lat': a, 'lon': b} for a, b in cur]))
    return rings

def num(v):
    if v is None: return None
    s = str(v).strip().lower()
    try:
        if s.endswith('ft') or s.endswith("'"):
            return float(s.rstrip("ft' ").strip()) * 0.3048
        if s.endswith('m'): s = s[:-1]
        return float(s.split(';')[0].strip())
    except ValueError:
        return None

DEFAULT_LEVELS = {'office': 8, 'commercial': 5, 'apartments': 6, 'hotel': 10, 'residential': 3,
                  'retail': 2, 'church': 3, 'cathedral': 4, 'parking': 5, 'stadium': 7,
                  'train_station': 3, 'university': 4, 'public': 4, 'industrial': 2, 'school': 3}

def height_of(t, eid):
    h = num(t.get('height'))
    if h and h > 1.5: return h, 'height'
    lv = num(t.get('building:levels'))
    if lv and lv > 0: return lv * 3.6 + 1.2, 'levels'
    b = t.get('building', 'yes')
    lv = DEFAULT_LEVELS.get(b)
    if lv is None:
        lv = [3, 4, 5, 6, 8, 4, 10, 5][eid % 8]
    return lv * 3.6 + 1.2, 'default'

CLIP = (-2600, -1900, 1100, 1900)  # xmin, zmin, xmax, zmax

def clip_half(poly, inside, isect):
    out = []
    if not poly: return out
    s = poly[-1]
    for e in poly:
        if inside(e):
            if not inside(s): out.append(isect(s, e))
            out.append(e)
        elif inside(s):
            out.append(isect(s, e))
        s = e
    return out

def clip_rect(poly):
    x0, z0, x1, z1 = CLIP
    def lerp(a, b, t): return (round(a[0] + (b[0]-a[0]) * t, 1), round(a[1] + (b[1]-a[1]) * t, 1))
    p = list(poly)
    p = clip_half(p, lambda q: q[0] >= x0, lambda a, b: lerp(a, b, (x0-a[0]) / (b[0]-a[0])))
    p = clip_half(p, lambda q: q[0] <= x1, lambda a, b: lerp(a, b, (x1-a[0]) / (b[0]-a[0])))
    p = clip_half(p, lambda q: q[1] >= z0, lambda a, b: lerp(a, b, (z0-a[1]) / (b[1]-a[1])))
    p = clip_half(p, lambda q: q[1] <= z1, lambda a, b: lerp(a, b, (z1-a[1]) / (b[1]-a[1])))
    dd = []
    for q in p:
        if not dd or dd[-1] != q: dd.append(q)
    if len(dd) > 1 and dd[0] == dd[-1]: dd = dd[:-1]
    return dd

def clip_water(w):
    o = clip_rect(w['p'])
    if len(o) < 3: return None
    w['p'] = o
    hs = [clip_rect(h) for h in w.get('holes', [])]
    hs = [h for h in hs if len(h) >= 3]
    if hs: w['holes'] = hs
    else: w.pop('holes', None)
    return w

def main():
    d = json.load(open(os.path.join(ROOT, 'data', 'osm-raw.json')))
    els = d['elements']
    buildings, roads, parks, water, trees, landmarks = [], [], [], [], [], {}
    hsrc = {'height': 0, 'levels': 0, 'default': 0}

    def add_building(rings_outer, holes, t, eid):
        name = t.get('name', '')
        if name == 'Gateway Arch' or t.get('building:shape') == 'arch':
            landmarks['arch_footprint'] = rings_outer[0]
            return
        for r in rings_outer:
            if len(r) < 3 or area(r) < 12: continue
            h, src = height_of(t, eid)
            hsrc[src] += 1
            mh = num(t.get('min_height')) or 0
            b = {'p': r, 'h': round(h, 1), 't': t.get('building', 'yes')}
            if mh > 0: b['mh'] = round(mh, 1)
            hs = [hh for hh in holes if len(hh) >= 3]
            if hs: b['holes'] = hs
            if name: b['n'] = name
            if t.get('building') == 'stadium' or t.get('leisure') == 'stadium': b['stadium'] = 1
            if t.get('building:colour'): b['c'] = t['building:colour']
            buildings.append(b)

    ROAD_W = {'motorway': 16, 'motorway_link': 8, 'trunk': 15, 'primary': 14, 'secondary': 12,
              'tertiary': 11, 'residential': 9, 'unclassified': 9, 'service': 5, 'pedestrian': 7,
              'living_street': 8}
    SKIP_HW = {'footway', 'steps', 'cycleway', 'path', 'proposed', 'construction', 'track', 'corridor',
               'platform', 'elevator', 'bus_stop', 'raceway', 'bridleway'}

    for e in els:
        t = e.get('tags', {})
        if e['type'] == 'node' and t.get('natural') == 'tree':
            trees.append(list(proj(e['lat'], e['lon'])))
            continue
        if e['type'] == 'way':
            g = e.get('geometry')
            if not g: continue
            closed = len(g) > 3 and g[0] == g[-1]
            if 'building' in t:
                if t['building'] == 'roof' and not t.get('name'): continue
                if closed: add_building([ring_from_geom(g)], [], t, e['id'])
                continue
            if 'highway' in t:
                hw = t['highway']
                if hw in SKIP_HW: continue
                pts = [proj(p['lat'], p['lon']) for p in g if p]
                pts2 = [p for i, p in enumerate(pts) if i == 0 or p != pts[i-1]]
                if len(pts2) < 2: continue
                w = num(t.get('width')) or ROAD_W.get(hw, 8)
                lanes = num(t.get('lanes'))
                if lanes and not t.get('width') and hw not in ('service',):
                    w = max(w * 0.7, lanes * 3.4 + 1.5)
                if t.get('tunnel') == 'yes' and hw != 'motorway': continue
                r = {'p': pts2, 'w': round(min(w, 26), 1), 'k': hw}
                if t.get('name'): r['n'] = t['name']
                if t.get('bridge') and t.get('bridge') != 'no': r['br'] = 1
                roads.append(r)
                continue
            if closed and (t.get('leisure') in ('park', 'garden', 'dog_park') or t.get('landuse') in ('grass', 'recreation_ground')):
                r = ring_from_geom(g)
                if len(r) >= 3 and area(r) > 25:
                    k = t.get('leisure') or t.get('landuse')
                    p = {'p': r, 'k': k}
                    if t.get('name'): p['n'] = t['name']
                    parks.append(p)
                continue
            if closed and (t.get('natural') == 'water' or t.get('waterway') == 'riverbank'):
                r = ring_from_geom(g)
                if len(r) >= 3:
                    water.append({'p': r, 'k': t.get('water') or 'water', **({'n': t['name']} if t.get('name') else {})})
                continue
        if e['type'] == 'relation':
            outers = stitch(e['members'], 'outer')
            inners = stitch(e['members'], 'inner')
            if 'building' in t:
                if t.get('building') == 'stadium':
                    # Busch Stadium: brick bowl = outer minus inner; field = inner ring
                    for r in outers:
                        buildings.append({'p': r, 'h': 30, 't': 'stadium', 'stadium': 1, 'holes': inners,
                                          'n': t.get('name', 'Stadium')})
                        hsrc['levels'] += 1
                    if inners and t.get('name') == 'Busch Stadium':
                        landmarks['busch_field'] = inners[0]
                        landmarks['busch_outer'] = outers[0]
                    continue
                add_building(outers, inners, t, e['id'])
            elif t.get('leisure') in ('park', 'garden'):
                for r in outers:
                    p = {'p': r, 'k': t['leisure']}
                    if inners: p['holes'] = inners
                    if t.get('name'): p['n'] = t['name']
                    parks.append(p)
                    if t.get('name') == 'Gateway Arch National Park': landmarks['arch_grounds'] = r
            elif t.get('natural') == 'water':
                for r in outers:
                    w = {'p': r, 'k': t.get('water') or 'water'}
                    if inners: w['holes'] = inners
                    if t.get('name'): w['n'] = t['name']
                    if t.get('water') == 'river':
                        w['river'] = 1
                        w = clip_water(w)
                        if not w: continue
                    water.append(w)

    # Named landmarks
    named = {}
    for b in buildings + parks:
        if b.get('n'): named[b['n']] = b['p']
    def centroid(r):
        return [round(sum(p[0] for p in r) / len(r), 1), round(sum(p[1] for p in r) / len(r), 1)]
    lm = {'Gateway Arch': [0, 0]}
    for key, label in [('Busch Stadium', 'Busch Stadium'), ('Kiener Plaza', 'Kiener Plaza'),
                       ('Citygarden', 'Citygarden'), ('Old Courthouse', 'Old Courthouse')]:
        if key in named: lm[label] = centroid(named[key])
    lm['Riverfront'] = list(proj(38.6234, -90.1826))
    if 'busch_field' in landmarks: lm['Busch Stadium'] = centroid(landmarks['busch_field'])

    out = {
        'meta': {
            'source': 'OpenStreetMap via Overpass API',
            'attribution': '© OpenStreetMap contributors',
            'license': 'ODbL',
            'osm_base': d.get('osm3s', {}).get('timestamp_osm_base'),
            'bbox': BBOX, 'origin': [LAT0, LON0],
            'axes': 'x = meters east, z = meters south, origin = Gateway Arch',
        },
        'landmarks': lm,
        'buildings': buildings, 'roads': roads, 'parks': parks, 'water': water, 'trees': trees,
    }
    if 'arch_grounds' in landmarks: out['arch_grounds'] = landmarks['arch_grounds']
    path = os.path.join(ROOT, 'data', 'stl-downtown.json')
    json.dump(out, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
    stats = {
        'buildings': len(buildings), 'road_segments': len(roads), 'parks': len(parks),
        'water': len(water), 'river_polys': sum(1 for w in water if w.get('river')),
        'trees': len(trees), 'height_sources': hsrc, 'landmarks': lm,
        'bytes': os.path.getsize(path),
    }
    print(json.dumps(stats, indent=1))

main()
