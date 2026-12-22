"""Verifică romania.pmtiles înainte de publicare și scrie romania.json (ce citește aplicația).

check_map.py <romania.pmtiles> <romania.json>      cere: pip install pmtiles mapbox-vector-tile
"""
import gzip
import json
import math
import os
import sys
import time
from collections import Counter

import mapbox_vector_tile
from pmtiles.reader import MmapSource, Reader

path, out = sys.argv[1], sys.argv[2]
size = os.path.getsize(path)
bad = []


def ok(cond, what):
    print("ok " if cond else "RĂU", what)
    if not cond:
        bad.append(what)


def tile(z, lon, lat):
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    raw = reader.get(z, x, y)
    return mapbox_vector_tile.decode(gzip.decompress(raw)) if raw else {}


with open(path, "rb") as f:
    reader = Reader(MmapSource(f))
    h = reader.header()
    ok(h["max_zoom"] == 14, "zoom maxim 14")
    # GitHub Releases primește fișiere sub 2 GiB
    ok(size < 2 * 1024**3 - 1, f"mărimea {size / 1e6:.0f} MB")
    ok(size > 50e6, "nu e gol")

    # munți din toată țara: curbe, drumuri forestiere și grade
    grades, layers = Counter(), Counter()
    for lon, lat in [(25.45, 45.44), (24.6, 45.55), (22.88, 45.36), (24.85, 47.55), (22.6, 46.5), (26.2, 45.6), (25.95, 46.95), (23.6, 45.45)]:
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                t = tile(12, lon + dx * 0.09, lat + dy * 0.06)
                for name, layer in t.items():
                    layers[name] += len(layer["features"])
                for x in t.get("road", {}).get("features", []):
                    p = x["properties"]
                    if p["kind"] == "track":
                        grades[p.get("grade", "fără")] += 1
    print("straturi:", dict(layers))
    print("drumuri forestiere pe grade:", dict(grades))
    for need in ["road", "contour", "landcover", "waterway", "place", "peak", "poi"]:
        ok(layers[need] > 0, f"stratul {need}")
    ok(sum(v for k, v in grades.items() if k != "fără") > 50, "tracktype ajunge în hartă")
    ok("water" in tile(8, 29.2, 44.1), "marea")

json.dump({"version": time.strftime("%Y-%m-%d"), "bytes": size}, open(out, "w"))
print(open(out).read())
sys.exit(1 if bad else 0)
