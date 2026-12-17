#!/usr/bin/env python3
"""Crop the full baked downtown map (data/stl-downtown-full.json) to the downtown core."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
X0, Z0, X1, Z1 = -930, -410, 330, 430   # ~1.26 km x 0.84 km: Busch Stadium + 7th St west, riverfront east
M = 40  # margin for polygon inclusion

def inside_box(p, m=0):
    return X0 - m <= p[0] <= X1 + m and Z0 - m <= p[1] <= Z1 + m

def centroid(r):
    return [sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)]

def clip_line(pts):
    # split polyline into runs of points inside the box (keep one outside neighbour for continuity)
    runs, cur = [], []
    for i, p in enumerate(pts):
        if inside_box(p, 10):
            if not cur and i > 0: cur.append(pts[i - 1])
            cur.append(p)
        else:
            if cur:
                cur.append(p); runs.append(cur); cur = []
    if cur: runs.append(cur)
    return [r for r in runs if len(r) >= 2]

def clip_rect(poly):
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
    def lerp(a, b, t): return [round(a[0] + (b[0]-a[0]) * t, 1), round(a[1] + (b[1]-a[1]) * t, 1)]
    p = [list(q) for q in poly]
    p = clip_half(p, lambda q: q[0] >= X0, lambda a, b: lerp(a, b, (X0-a[0]) / (b[0]-a[0])))
    p = clip_half(p, lambda q: q[0] <= X1, lambda a, b: lerp(a, b, (X1-a[0]) / (b[0]-a[0])))
    p = clip_half(p, lambda q: q[1] >= Z0, lambda a, b: lerp(a, b, (Z0-a[1]) / (b[1]-a[1])))
    p = clip_half(p, lambda q: q[1] <= Z1, lambda a, b: lerp(a, b, (Z1-a[1]) / (b[1]-a[1])))
    return p

d = json.load(open(os.path.join(ROOT, 'data', 'stl-downtown-full.json')))
out = dict(d)
out['buildings'] = [b for b in d['buildings'] if inside_box(centroid(b['p']), M)]
roads = []
for r in d['roads']:
    for run in clip_line(r['p']):
        rr = dict(r); rr['p'] = run; roads.append(rr)
out['roads'] = roads
parks = []
for p in d['parks']:
    if all(inside_box(q, 0) for q in p['p']): parks.append(p)
    else:
        c = clip_rect(p['p'])
        if len(c) >= 3:
            pp = dict(p); pp['p'] = c; pp.pop('holes', None); parks.append(pp)
out['parks'] = parks
water = []
for w in d['water']:
    c = clip_rect(w['p'])
    if len(c) >= 3:
        ww = dict(w); ww['p'] = c
        hs = [clip_rect(h) for h in w.get('holes', [])]
        hs = [h for h in hs if len(h) >= 3]
        if hs: ww['holes'] = hs
        else: ww.pop('holes', None)
        water.append(ww)
out['water'] = water
out['trees'] = [t for t in d['trees'] if inside_box(t)]
if 'arch_grounds' in d:
    c = clip_rect(d['arch_grounds'])
    out['arch_grounds'] = c if len(c) >= 3 else d['arch_grounds']
out['meta'] = dict(d['meta'])
out['meta']['core_bounds_m'] = {'x': [X0, X1], 'z': [Z0, Z1]}
out['meta']['note'] = 'Cropped to the downtown core around the Gateway Arch, riverfront, Old Courthouse, Kiener Plaza and Busch Stadium.'
out['bounds'] = {'x0': X0, 'z0': Z0, 'x1': X1, 'z1': Z1}
path = os.path.join(ROOT, 'data', 'stl-downtown.json')
json.dump(out, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
print(json.dumps({'buildings': len(out['buildings']), 'roads': len(out['roads']), 'parks': len(out['parks']), 'water': len(out['water']), 'trees': len(out['trees']), 'bytes': os.path.getsize(path), 'landmarks': out['landmarks']}))
