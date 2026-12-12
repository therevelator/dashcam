#!/usr/bin/env python3
"""
Harta limitelor de viteză pentru DashCam, din OpenStreetMap (ODbL).

Citește un extras .osm.pbf (ex. Geofabrik romania-latest) și scrie un fișier binar compact pe
care aplicația îl citește bucată cu bucată (o celulă de 0,05° ≈ 5,5 × 3,9 km la noi), fără internet.

Pentru fiecare drum carosabil: limita pe sens (maxspeed, maxspeed:forward/backward, RO:urban…)
sau, dacă lipsește, limita legală după tipul drumului și după cum pare a fi în/afara localității
(OUG 195/2002 art. 49–50: localitate 50, autostradă 130, drum expres / național european 100,
restul 90). Limitele deduse sunt marcate, ca aplicația să le arate ca „estimate”.

Format (little endian):
  antet 32 B: "DCSL", u16 versiune, u16 celula în miimi de grad (50), u32 nr. celule,
              u32 data (AAAALLZZ), u32 nr. drumuri, 12 B rezervat
  index: nr. celule × (i16 cy, i16 cx, u32 offset, u32 lungime), sortat după (cy, cx);
         celula (cy, cx) = [cy·0,05, (cy+1)·0,05) × [cx·0,05, (cx+1)·0,05)
  celulă: u32 nr. bucăți, apoi bucăți:
         u32 id drum OSM, u8 limita înainte, u8 limita înapoi (0 = interzis / necunoscut),
         u8 clasa, u8 flaguri (1 = sens unic, 2 = limită din hartă, 4 = în localitate,
         8 = drum european), u16 nr. puncte, puncte i16 lat, i16 lon în 1e-5° față de colțul celulei
"""
import argparse
import math
import struct
import sys
import time
from collections import defaultdict

import osmium

CELL = 0.05
SCALE = 100_000  # 1e-5° ≈ 1,1 m
MAGIC = b'DCSL'
VERSION = 1

# clasele drumurilor (aplicația are aceeași listă în src/lib/speedMap.ts)
CLASSES = [
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
    'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link',
    'tertiary_link', 'road', 'service',
]
CLS = {c: i for i, c in enumerate(CLASSES)}
# drumurile de serviciu (parcări, curți) intră doar dacă au limită pusă explicit
SERVICE_SKIP = {'parking_aisle', 'driveway', 'drive-through', 'emergency_access'}

# localitățile: raza în care un drum fără limită e considerat „în localitate”
PLACE_RADIUS = {'city': 3500, 'town': 1600, 'village': 650, 'suburb': 1200, 'quarter': 600, 'neighbourhood': 350}

# valori text pentru maxspeed (wiki OSM: Speed limit string values for Romania)
ZONES = {
    'ro:urban': 50, 'ro:rural': 90, 'ro:trunk': 100, 'ro:motorway': 130,
    'ro:living_street': 20, 'ro:zone20': 20, 'ro:zone30': 30, 'walk': 5,
}


def parse_speed(v):
    """km/h sau None. 'none' / 'signals' / variabil -> None (nu inventăm)."""
    if not v:
        return None
    v = v.strip().lower().split(';')[0].strip()
    if v in ZONES:
        return ZONES[v]
    if v.startswith('ro:zone') and v[7:].isdigit():
        return int(v[7:])
    mph = v.endswith('mph')
    num = v.replace('mph', '').replace('km/h', '').replace('kmh', '').strip()
    try:
        x = float(num)
    except ValueError:
        return None
    if mph:
        x *= 1.609
    x = int(round(x))
    return x if 1 <= x <= 250 else None


def legal_default(cls, urban, european):
    """Limita legală pentru autoturisme când harta nu spune nimic (None = nu ghicim)."""
    if cls == 'motorway':
        return 130
    if cls == 'living_street':
        return 20
    if cls.endswith('_link') or cls == 'service':
        return None  # bretele: de obicei au semn propriu, iar limita legală ar fi înșelătoare
    if urban or cls == 'residential':
        return 50
    if cls == 'trunk':
        return 100
    if european and cls in ('primary', 'secondary'):
        return 100
    return 90


class PlaceIndex:
    """Grilă simplă de ~1 km cu localitățile (nod + rază)."""

    def __init__(self):
        self.grid = defaultdict(list)

    def add(self, lat, lon, radius):
        self.grid[(int(lat * 100), int(lon * 70))].append((lat, lon, radius))

    def urban(self, lat, lon):
        gy, gx = int(lat * 100), int(lon * 70)
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                for plat, plon, r in self.grid.get((gy + dy, gx + dx), ()):
                    if dist_m(lat, lon, plat, plon) <= r:
                        return True
        return False


def dist_m(a_lat, a_lon, b_lat, b_lon):
    k = math.cos(math.radians((a_lat + b_lat) / 2))
    dy = (a_lat - b_lat) * 111_320
    dx = (a_lon - b_lon) * 111_320 * k
    return math.hypot(dx, dy)


def simplify(pts, tol_m):
    """Douglas–Peucker în metri (aproximare plană locală)."""
    if len(pts) < 3:
        return pts
    lat0 = pts[0][0]
    k = math.cos(math.radians(lat0)) * 111_320
    xy = [((p[1]) * k, p[0] * 111_320) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]
        bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if L2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best:
                best, bi = d, i
        if best > tol_m:
            keep[bi] = True
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k_ in zip(pts, keep) if k_]


def densify(pts, max_m):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        d = dist_m(a[0], a[1], b[0], b[1])
        n = int(d // max_m)
        for i in range(1, n + 1):
            t = i / (n + 1)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out.append(b)
    return out


def cell_of(lat, lon):
    return (math.floor(lat / CELL), math.floor(lon / CELL))


class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.places = PlaceIndex()
        self.ways = []  # (id, cls, fwd, bwd, flags, pts)
        self.stats = defaultdict(int)

    def node(self, n):
        p = n.tags.get('place')
        if p in PLACE_RADIUS and n.location.valid():
            self.places.add(n.location.lat, n.location.lon, PLACE_RADIUS[p])

    def way(self, w):
        t = w.tags
        hw = t.get('highway')
        if hw not in CLS:
            return
        if t.get('area') == 'yes' or t.get('access') in ('no', 'private') and hw == 'service':
            return
        if hw == 'service' and (t.get('service') in SERVICE_SKIP or not t.get('maxspeed')):
            return
        try:
            pts = [(nd.location.lat, nd.location.lon) for nd in w.nodes if nd.location.valid()]
        except osmium.InvalidLocationError:
            return
        if len(pts) < 2:
            return
        oneway = t.get('oneway')
        if hw in ('motorway', 'motorway_link') and oneway is None:
            oneway = 'yes'
        if t.get('junction') in ('roundabout', 'circular') and oneway is None:
            oneway = 'yes'
        if oneway == '-1':
            pts.reverse()
            oneway = 'yes'
        one = oneway in ('yes', 'true', '1')

        base = parse_speed(t.get('maxspeed'))
        fwd = parse_speed(t.get('maxspeed:forward')) or base
        bwd = parse_speed(t.get('maxspeed:backward')) or base
        if oneway == 'yes' and t.get('oneway') == '-1':
            fwd, bwd = bwd, fwd
        explicit = fwd is not None or bwd is not None

        refs = (t.get('int_ref') or '') + ';' + (t.get('ref') or '')
        european = any(r.strip().upper().startswith('E') for r in refs.split(';') if r.strip())
        # în localitate: etichetele de zonă au prioritate, apoi localitatea din jurul mijlocului drumului
        zone = (t.get('maxspeed:type') or t.get('source:maxspeed') or t.get('zone:maxspeed') or '').lower()
        if zone in ('ro:urban', 'ro:zone30', 'ro:zone20', 'ro:living_street'):
            urban = True
        elif zone in ('ro:rural', 'ro:trunk', 'ro:motorway'):
            urban = False
        else:
            mid = pts[len(pts) // 2]
            urban = hw in ('residential', 'living_street') or self.places.urban(mid[0], mid[1])
        if not explicit:
            d = legal_default(hw, urban, european)
            if zone in ZONES:
                d = ZONES[zone]
            fwd = bwd = d
            self.stats['estimat' if d else 'necunoscut'] += 1
        else:
            fwd = fwd or bwd
            bwd = bwd or fwd
            self.stats['din hartă'] += 1
        flags = (1 if one else 0) | (2 if explicit else 0) | (4 if urban else 0) | (8 if european else 0)
        self.ways.append((w.id, CLS[hw], fwd or 0, 0 if one else (bwd or 0), flags, pts))


def build(pbf, out, tol, built):
    t0 = time.time()
    h = Handler()
    h.apply_file(pbf, locations=True, idx='flex_mem')
    print(f'drumuri: {len(h.ways)}  {dict(h.stats)}  ({time.time() - t0:.0f} s)', flush=True)

    cells = defaultdict(list)
    npts = 0
    for wid, cls, fwd, bwd, flags, pts in h.ways:
        pts = densify(simplify(pts, tol), 400)
        # fiecare segment intră în celulele capetelor lui; o bucată = segmente consecutive din aceeași celulă
        seg_cells = [{cell_of(*a), cell_of(*b)} for a, b in zip(pts, pts[1:])]
        for c in set().union(*seg_cells):
            run = None
            for i, sc in enumerate(seg_cells):
                if c in sc:
                    if run is None:
                        run = [pts[i]]
                    run.append(pts[i + 1])
                elif run is not None:
                    cells[c].append((wid, fwd, bwd, cls, flags, run))
                    run = None
            if run is not None:
                cells[c].append((wid, fwd, bwd, cls, flags, run))

    keys = sorted(cells)
    blobs = []
    for (cy, cx) in keys:
        lat0, lon0 = cy * CELL, cx * CELL
        b = bytearray(struct.pack('<I', len(cells[(cy, cx)])))
        for wid, fwd, bwd, cls, flags, run in cells[(cy, cx)]:
            if len(run) > 65535:
                run = run[:65535]
            b += struct.pack('<IBBBBH', wid & 0xFFFFFFFF, fwd, bwd, cls, flags, len(run))
            for lat, lon in run:
                dy = round((lat - lat0) * SCALE)
                dx = round((lon - lon0) * SCALE)
                b += struct.pack('<hh', max(-32768, min(32767, dy)), max(-32768, min(32767, dx)))
            npts += len(run)
        blobs.append(bytes(b))

    header = MAGIC + struct.pack('<HHIII', VERSION, int(CELL * 1000), len(keys), built, len(h.ways)) + bytes(12)
    off = len(header) + 12 * len(keys)
    index = bytearray()
    for (cy, cx), blob in zip(keys, blobs):
        index += struct.pack('<hhII', cy, cx, off, len(blob))
        off += len(blob)
    with open(out, 'wb') as f:
        f.write(header)
        f.write(index)
        for blob in blobs:
            f.write(blob)
    print(f'celule: {len(keys)}  puncte: {npts}  fișier: {off / 1e6:.1f} MB  ({time.time() - t0:.0f} s)')
    return h.stats


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('pbf')
    ap.add_argument('out')
    ap.add_argument('--tolerance', type=float, default=2.5, help='simplificare geometrie, m')
    ap.add_argument('--date', type=int, default=int(time.strftime('%Y%m%d')))
    a = ap.parse_args()
    build(a.pbf, a.out, a.tolerance, a.date)
    sys.exit(0)
