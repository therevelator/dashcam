"""Înălțimile României pentru umbrele de pe harta 3D, din Copernicus DEM GLO-30.

relief.py <romania-relief.pmtiles> <romania-relief.json> [placă, ex. N45_00_E025 …]      cere: pip install rasterio pmtiles pillow

Plăci PNG de 512 px, zoom 6–10, în codarea Terrarium: înălțime = R * 256 + G + B / 256 - 32768.
"""
import io
import json
import math
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from PIL import Image
from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

OUT, META = sys.argv[1:3]
WORK = os.environ.get("WORK", "data/dem")
ZOOMS = range(6, 11)
SIZE = 512
# jumătate de metru: mai fin decât vede umbra, iar fișierul iese de câteva ori mai mic
STEP = 0.5
WORLD = 20037508.342789244
# fiecare grad pe care îl atinge România: latitudine, de la, până la longitudine (ca în contours.sh)
ROWS = [(43, 22, 28), (44, 21, 29), (45, 20, 29), (46, 20, 28), (47, 21, 28), (48, 22, 27)]
CELLS = sys.argv[3:] or [f"N{lat}_00_E{lon:03d}" for lat, a, b in ROWS for lon in range(a, b + 1)]


def fetch(cell):
    to = f"{WORK}/{cell}.tif"
    if not os.path.exists(to):
        n = f"Copernicus_DSM_COG_10_{cell}_00_DEM"
        r = subprocess.run(["curl", "-fsS", "--retry", "5", "-o", to + ".part", f"https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif"])
        if r.returncode == 22:
            print("fără placă (numai mare):", cell)
            return None
        r.check_returncode()
        os.replace(to + ".part", to)
    return to


def tile_range(z, cell):
    lat, lon = map(int, re.match(r"N(\d+)_00_E(\d+)", cell).groups())
    n = 2**z
    col = lambda x: int((x + 180) / 360 * n)
    row = lambda y: int((1 - math.asinh(math.tan(math.radians(y))) / math.pi) / 2 * n)
    e = 1e-9
    return [(z, x, y) for x in range(col(lon), col(lon + 1 - e) + 1) for y in range(row(lat + 1 - e), row(lat) + 1)]


def encode(m):
    v = np.round(np.nan_to_num(m, nan=0.0) / STEP) * STEP + 32768
    whole = np.floor(v)
    rgb = np.dstack([whole // 256, whole % 256, (v - whole) * 256]).astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(rgb).save(b, "PNG", compress_level=9)
    return b.getvalue()


def render(job):
    vrt, (z, x, y) = job
    side = 2 * WORLD / 2**z
    left, top = -WORLD + x * side, WORLD - y * side
    with rasterio.open(vrt) as src, WarpedVRT(
        src, crs="EPSG:3857", transform=from_bounds(left, top - side, left + side, top, SIZE, SIZE), width=SIZE, height=SIZE, resampling=Resampling.average if z < 10 else Resampling.bilinear, dtype="float32", src_nodata=None, add_alpha=False
    ) as w:
        m = w.read(1)
    return (z, x, y), encode(m), float(m.max())


os.makedirs(WORK, exist_ok=True)
with ThreadPoolExecutor(8) as p:
    files = [f for f in p.map(fetch, CELLS) if f]
vrt = f"{WORK}/relief.vrt"
subprocess.run(["gdalbuildvrt", "-q", "-overwrite", "-resolution", "highest", vrt, *files], check=True)

jobs = sorted({t for z in ZOOMS for c in CELLS for t in tile_range(z, c)}, key=lambda t: zxy_to_tileid(*t))
print(len(files), "bucăți de teren,", len(jobs), "plăci", flush=True)
lats = [int(c[1:3]) for c in CELLS]
lons = [int(c[8:11]) for c in CELLS]
top = 0.0
with open(OUT, "wb") as f, ThreadPoolExecutor(os.cpu_count()) as p:
    w = Writer(f)
    for (z, x, y), png, high in p.map(render, [(vrt, j) for j in jobs]):
        w.write_tile(zxy_to_tileid(z, x, y), png)
        top = max(top, high)
    e7 = lambda v: int(v * 1e7)
    w.finalize(
        {
            "tile_type": TileType.PNG,
            "tile_compression": Compression.NONE,
            "min_lon_e7": e7(min(lons)), "min_lat_e7": e7(min(lats)), "max_lon_e7": e7(max(lons) + 1), "max_lat_e7": e7(max(lats) + 1),
            "center_zoom": 8, "center_lon_e7": e7(25), "center_lat_e7": e7(45.9),
        },
        {"name": "Relief România", "encoding": "terrarium", "attribution": "Copernicus DEM © DLR, Airbus"},
    )

# ---- verificare
with open(OUT, "rb") as f:
    r = Reader(MmapSource(f))
    h = r.header()
    assert (h["min_zoom"], h["max_zoom"]) == (min(ZOOMS), max(ZOOMS)), h
    if not sys.argv[3:]:
        assert 2400 < top < 2560, f"cel mai înalt punct: {top}"

        def height(lon, lat, z=10):
            n = 2**z
            fx, fy = (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
            a = np.asarray(Image.open(io.BytesIO(r.get(z, int(fx), int(fy)))).convert("RGB")).astype(float)
            q = a[int(fy % 1 * SIZE), int(fx % 1 * SIZE)]
            return q[0] * 256 + q[1] + q[2] / 256 - 32768

        for name, lon, lat, lo, hi in [("București", 26.1, 44.43, 60, 110), ("Brașov", 25.59, 45.65, 540, 700), ("Moldoveanu", 24.736, 45.5995, 2350, 2560)]:
            m = height(lon, lat)
            print(name, round(m), "m")
            assert lo < m < hi, name
size = os.path.getsize(OUT)
json.dump({"version": time.strftime("%Y-%m-%d"), "bytes": size}, open(META, "w"))
print(f"{size / 1e6:.1f} MB, cel mai înalt punct {top:.0f} m")
