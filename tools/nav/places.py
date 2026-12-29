"""Locurile de căutat și traseele marcate, din același extras OpenStreetMap ca rutele.

places.py <ro.osm.pbf> <places.tsv> <trails.tsv> <houses.tsv>      cere: pip install osmium shapely

places.tsv: nume simplificat, nume, tip, lat, lon, altitudine, unde e, iar la străzi unde îi stau
numerele în houses.tsv (octet, lungime). Cele importante primele.
houses.tsv: un rând = o stradă; „16B,12,-340;” = numărul și cât e de la punctul străzii, în 1e-5 grade (lat, lon).
trails.tsv: nume, semn (osmc:symbol), rețea, km, capete, unde e, linia (polyline cu 5 zecimale; bucățile despărțite de spațiu).
Doar ce scrie în OpenStreetMap: ce lipsește rămâne gol.
"""
import collections
import math
import re
import sys
import unicodedata

import osmium
from shapely import STRtree, wkb
from shapely.geometry import LineString, MultiLineString, Point
from shapely.ops import linemerge

PBF, OUT_PLACES, OUT_TRAILS, OUT_HOUSES = sys.argv[1:5]
KX = math.cos(math.radians(45.9))


def fold(s):
    s = unicodedata.normalize("NFD", s.lower())
    return " ".join("".join(c if c.isalnum() else " " for c in s if not unicodedata.combining(c)).split())


def clean(s):
    return " ".join((s or "").split())


TYPES = {"str": "strada", "bd": "bulevardul", "bdul": "bulevardul", "blvd": "bulevardul", "bulevard": "bulevardul", "sos": "soseaua", "sosea": "soseaua", "al": "aleea", "pta": "piata", "spl": "splaiul", "splai": "splaiul", "intr": "intrarea", "cal": "calea", "prel": "prelungirea"}
KINDS = set(TYPES.values()) | {"drumul"}


def street_key(s):
    w = fold(s).replace("b dul ", "bulevardul ").replace("p ta ", "piata ").split()
    return " ".join([TYPES.get(w[0], w[0]), *w[1:]]) if w else ""


def bare(key):
    a, _, b = key.partition(" ")
    return b if a in KINDS and b else key


def numbers(s):
    """„16 b” -> 16B; „12-14” și „12;14” -> amândouă"""
    out = []
    for x in re.split(r"[;,\-–]", s):
        m = re.match(r"\s*(?:nr\.?\s*)?(\d{1,4})\s*([A-Za-z]?)(?![A-Za-z])", x)
        if m and int(m[1]):
            out.append(str(int(m[1])) + m[2].upper())
    return out


def ele(t):
    try:
        v = float(t.get("ele", "").replace(",", ".").replace("m", "").strip())
        return str(round(v)) if -50 < v < 9000 else ""
    except ValueError:
        return ""


def kind(t):
    """Tipul locului sau None. Aceleași nume în src/lib/nav/places.ts."""
    n, tr, am, hi = (t.get(k) for k in ("natural", "tourism", "amenity", "historic"))
    if t.get("place") in ("city", "town", "village", "hamlet"):
        return t["place"]
    if n in ("peak", "volcano", "hill"):
        name = fold(t.get("name", ""))
        return "hill" if n == "hill" or name.startswith(("dealul ", "dealu ", "deal ", "magura ")) else "peak"
    if n == "saddle" or t.get("mountain_pass") == "yes":
        return "pass"
    if tr == "wilderness_hut" or (am == "shelter" and t.get("shelter_type") in ("basic_hut", "lean_to", "rock_shelter")):
        return "refuge"
    if am == "shelter" and "refugi" in fold(t.get("name", "")):
        return "refuge"
    if tr == "alpine_hut":
        return "hut"
    if t.get("waterway") == "waterfall" or n == "waterfall":
        return "waterfall"
    if n == "cave_entrance":
        return "cave"
    if n == "spring" or am == "drinking_water":
        return "spring"
    if tr == "viewpoint":
        return "view"
    if tr == "camp_site":
        return "camp"
    if am == "monastery" or hi == "monastery" or t.get("building") == "monastery":
        return "monastery"
    if hi in ("castle", "fort", "ruins"):
        return "castle"
    if am == "fuel":
        return "fuel"
    if am == "hospital":
        return "hospital"
    return None


ORDER = ["city", "town", "peak", "village", "hut", "refuge", "lake", "hill", "pass", "waterfall", "cave", "castle", "monastery", "view", "camp", "hamlet", "hospital", "fuel", "spring", "street"]
# fără nume rămân doar cele care ajută la munte
NAMELESS = {"refuge", "hut", "spring"}
STREETS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "service", "track"}

places, streets, communes, counties, towns = [], collections.defaultdict(list), [], [], []
rels, member_ways = [], {}
houses = []  # (strada, numerele, lon, lat)
wkbf = osmium.geom.WKBFactory()

for r in osmium.FileProcessor(PBF, osmium.osm.RELATION):
    t = r.tags
    if t.get("type") == "route" and t.get("route") in ("hiking", "foot"):
        ids = [m.ref for m in r.members if m.type == "w"]
        if ids:
            rels.append((dict(t), ids))
            member_ways.update(dict.fromkeys(ids))

for o in osmium.FileProcessor(PBF).with_locations().with_areas():
    if o.is_way() and o.id in member_ways:
        pts = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(pts) > 1:
            member_ways[o.id] = pts
    t = o.tags
    if not len(t):
        continue
    if t.get("addr:housenumber") and t.get("addr:street") and (not o.is_area() or not o.from_way()) and not o.is_relation():
        at = None
        if o.is_node():
            at = (o.location.lon, o.location.lat)
        elif o.is_way():
            pts = [n for n in o.nodes if n.location.valid()]
            at = pts and (sum(n.lon for n in pts) / len(pts), sum(n.lat for n in pts) / len(pts))
        else:
            ring = [n for r in o.outer_rings() for n in r if n.location.valid()]
            at = ring and (sum(n.lon for n in ring) / len(ring), sum(n.lat for n in ring) / len(ring))
        ns = numbers(t["addr:housenumber"])
        if at and ns:
            houses.append((t["addr:street"], ns, *at))
    if o.is_way():
        if t.get("highway") in STREETS and t.get("name"):
            pts = [n for n in o.nodes if n.location.valid()]
            if pts:
                m = pts[len(pts) // 2]
                streets[clean(t["name"])].append((m.lon, m.lat))
        if t.get("waterway") == "waterfall" and t.get("name") and o.nodes[0].location.valid():
            places.append(("waterfall", clean(t["name"]), o.nodes[0].lon, o.nodes[0].lat, ele(t)))
        continue
    if o.is_node():
        k = kind(t)
        if k and (t.get("name") or k in NAMELESS):
            name = clean(t.get("name", ""))
            places.append((k, name, o.location.lon, o.location.lat, ele(t)))
            if k in ("city", "town", "village"):
                towns.append((k, name, o.location.lon, o.location.lat))
        continue
    if o.is_area():
        lake = t.get("natural") == "water" and t.get("name") and t.get("water", "lake") in ("lake", "reservoir", "pond", "tarn", "lagoon")
        admin = t.get("boundary") == "administrative" and t.get("admin_level") in ("4", "8", "9") and t.get("name")
        k = "lake" if lake else kind(t)
        if not admin and (not k or not (t.get("name") or k in NAMELESS) or t.get("place")):
            continue
        try:
            g = wkb.loads(wkbf.create_multipolygon(o), hex=True)
        except Exception:
            continue
        if admin:
            (counties if t["admin_level"] == "4" else communes).append((clean(t["name"]), g))
        else:
            p = g.representative_point()
            places.append((k, clean(t.get("name", "")), p.x, p.y, ele(t)))

print(f"{len(places)} locuri, {len(streets)} nume de străzi, {len(rels)} trasee, {len(communes)} comune, {len(counties)} județe", file=sys.stderr)

trees = [(STRtree([g for _, g in xs]), xs) for xs in (communes, counties)]


def inside(i, x, y):
    tree, xs = trees[i]
    p = Point(x, y)
    hit = [xs[j] for j in tree.query(p, predicate="within")]
    return min(hit, key=lambda a: a[1].area)[0] if hit else ""


vill = STRtree([Point(x * KX, y) for _, _, x, y in towns])


def nearest(x, y):
    """satul cel mai apropiat, până la 4 km"""
    j = vill.query_nearest(Point(x * KX, y), max_distance=4 / 111.2)
    return towns[j[0]][1] if len(j) else ""


def where(x, y, street=False):
    county, commune = inside(1, x, y), inside(0, x, y)
    # în București „satul cel mai apropiat” ar fi din Ilfov; sectorul e cel bun
    urban = county == "București" or any(commune.endswith(n) for k, n, *_ in cities if n)
    local = commune if urban or not street else nearest(x, y) or commune
    return ", ".join(dict.fromkeys(a for a in (local, county) if a))


cities = [t for t in towns if t[0] in ("city", "town")]
rows = {}
for k, name, x, y, e in places:
    # același loc desenat și ca punct, și ca suprafață
    rows.setdefault((k, fold(name), round(x * 200), round(y * 200)), (k, name, x, y, e))
out = [(k, n, y, x, e, where(x, y)) for k, n, x, y, e in rows.values()]
by_key, by_bare = collections.defaultdict(list), collections.defaultdict(list)  # punctele fiecărui nume de stradă
for name, pts in streets.items():
    by = collections.defaultdict(list)
    for x, y in pts:
        area = where(x, y, True)
        by[area].append((x, y))
        k = street_key(name)
        by_key[k].append((x, y, name, area))
        by_bare[bare(k)].append((x, y, name, area))
    for area, ps in by.items():
        mx, my = sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)
        x, y = min(ps, key=lambda p: (p[0] - mx) ** 2 + (p[1] - my) ** 2)
        out.append(("street", name, y, x, "", area))
out.sort(key=lambda r: (ORDER.index(r[0]), -int(r[4] or 0), r[1]))

# fiecare număr merge la bucata cea mai apropiată a străzii lui
name_trees = {}


def street_of(name, x, y):
    k = street_key(name)
    for by, key, far in ((by_key, k, 2000), (by_bare, bare(k), 500)):
        pts = by.get(key)
        if not pts:
            continue
        if (far, key) not in name_trees:
            name_trees[far, key] = STRtree([Point(p[0] * KX, p[1]) for p in pts])
        j = name_trees[far, key].query_nearest(Point(x * KX, y), max_distance=far / 111200)
        if len(j):
            return pts[j[0]][2:]
    return None


of_street, lost = collections.defaultdict(dict), 0
for name, ns, x, y in houses:
    s = street_of(name, x, y)
    lost += not s
    for n in ns if s else ():
        of_street[s].setdefault(n, (x, y))
where_houses, at = {}, 0
with open(OUT_HOUSES, "w", encoding="ascii", newline="\n") as f:
    for k, n, la, lo, e, a in out:
        got = of_street.get((n, a)) if k == "street" else None
        if got:
            row = "".join(f"{h},{round((y - round(la, 5)) * 1e5)},{round((x - round(lo, 5)) * 1e5)};" for h, (x, y) in sorted(got.items(), key=lambda i: (int(re.match(r"\d+", i[0])[0]), i[0])))
            where_houses[n, a] = f"{at},{len(row)}"
            f.write(row + "\n")
            at += len(row) + 1
with open(OUT_PLACES, "w", encoding="utf-8") as f:
    for k, n, la, lo, e, a in out:
        f.write("\t".join((fold(f"{n} {a}"), n, k, f"{la:.5f}", f"{lo:.5f}", e, a, *([where_houses[n, a]] if k == "street" and (n, a) in where_houses else []))) + "\n")


def poly5(pts):
    s, px, py = [], 0, 0
    for x, y in pts:
        a, b = round(y * 1e5), round(x * 1e5)
        for d in (a - py, b - px):
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 0x20:
                s.append(chr((0x20 | (d & 0x1F)) + 63))
                d >>= 5
            s.append(chr(d + 63))
        py, px = a, b
    return "".join(s)


def metres(g):
    return sum(math.hypot((a[0] - b[0]) * KX, a[1] - b[1]) * 111200 for part in g.geoms for a, b in zip(part.coords, part.coords[1:]))


n_trails = 0
symbols = 0
with open(OUT_TRAILS, "w", encoding="utf-8") as f:
    for t, ids in rels:
        parts = [LineString(member_ways[i]) for i in ids if member_ways.get(i)]
        if not parts:
            continue
        m = linemerge(MultiLineString(parts)) if len(parts) > 1 else parts[0]
        m = m if m.geom_type == "MultiLineString" else MultiLineString([m])
        km = metres(m) / 1000
        s = m.simplify(8 / 111200)
        s = s if s.geom_type == "MultiLineString" else MultiLineString([s])
        name = clean(t.get("name") or " - ".join(x for x in (t.get("from"), t.get("to")) if x) or t.get("ref"))
        c = m.geoms[0].coords[0]
        symbols += bool(t.get("osmc:symbol"))
        n_trails += 1
        ends = " - ".join(clean(x) for x in (t.get("from"), t.get("to")) if x)
        f.write("\t".join((name, clean(t.get("osmc:symbol")), clean(t.get("network")), f"{km:.1f}", ends, where(*c), " ".join(poly5(p.coords) for p in s.geoms))) + "\n")

count = collections.Counter(r[0] for r in out)
for k in ORDER:
    print(k, count[k])
n_houses = sum(map(len, of_street.values()))
print("numere de casă", n_houses, "pe", len(where_houses), "străzi; fără stradă pe hartă", lost, "din", len(houses))
print("refugii fără nume", sum(r[0] == "refuge" and not r[1] for r in out))
print("vârfuri fără altitudine", sum(r[0] == "peak" and not r[4] for r in out))
print("trasee", n_trails, "cu semn", symbols)
assert count["peak"] > 1000 and count["village"] > 5000 and count["street"] > 10000 and n_trails > 200, "lipsesc date"
assert any(r[1] == "Leaota" and r[0] == "peak" for r in out), "vf. Leaota lipsește"
