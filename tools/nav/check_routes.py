"""Rute de probă pe fișierul publicat. check_routes.py <romania-nav.tar>      cere: pip install pyvalhalla"""
import json
import sys
import tarfile
import tempfile

import valhalla

# la fel ca pe telefon: plăcile scoase într-un folder, citite împachetate
tiles = tempfile.mkdtemp()
with tarfile.open(sys.argv[1]) as tar:
    tar.extractall(tiles, filter="data")
a = valhalla.Actor(valhalla.get_config(tile_extract="", tile_dir=tiles, verbose=False))
CAR = {"use_tracks": 1, "service_penalty": 0}
FOOT = {"max_hiking_difficulty": 3}


def route(frm, to, costing, options):
    r = json.loads(a.route(json.dumps({
        "locations": [dict(zip(("lat", "lon"), p)) for p in (frm, to)], "costing": costing,
        "costing_options": {costing: options}, "language": "ro-RO", "units": "kilometers"})))
    s = r["trip"]["summary"]
    print(costing, f"{s['length']:.1f} km, {s['time'] / 60:.0f} min;", r["trip"]["legs"][0]["maneuvers"][0]["instruction"])
    return s["length"]


leaota = (45.32280, 25.31620)
badeni = (45.34766, 25.16381)
assert 8 < route(badeni, leaota, "auto", CAR) < 40, "nu urcă pe forestiere"
assert 8 < route(badeni, leaota, "pedestrian", FOOT) < 30, "nu merge pe potecă"
assert 150 < route((44.4268, 26.1025), (45.6427, 25.5887), "auto", {}) < 230, "București - Brașov"
