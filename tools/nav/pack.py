"""Pune graful și textele într-un singur .tar pe care motorul îl citește direct. pack.py <folder> <ieșire>

Primul fișier e index.bin (cerut de Valhalla: adresa, numărul și mărimea fiecărei plăci). Textele stau la
sfârșit; aplicația le găsește după pozițiile din romania-nav.json.
"""
import datetime
import io
import json
import pathlib
import struct
import sys
import tarfile

work, out = map(pathlib.Path, sys.argv[1:3])
tiles = sorted((work / "tiles").rglob("*.gph"))
assert len(tiles) > 50, "graful e gol"


def info(name, size):
    t = tarfile.TarInfo(name)
    t.size = size
    return t


def tile_id(p):
    level, *rest = p.relative_to(work / "tiles").with_suffix("").parts
    return int(level) | int("".join(rest)) << 3


pad = lambda n: (n + 511) // 512 * 512
pos = 512 + pad(16 * len(tiles))
index = b""
for p in tiles:
    index += struct.pack("<QII", pos + 512, tile_id(p), p.stat().st_size)
    pos += 512 + pad(p.stat().st_size)

dest = out / "romania-nav.tar"
where = {}
with tarfile.open(dest, "w", format=tarfile.USTAR_FORMAT) as tar:
    tar.addfile(info("index.bin", len(index)), io.BytesIO(index))
    for p in tiles:
        with p.open("rb") as f:
            tar.addfile(info(str(p.relative_to(work / "tiles")), p.stat().st_size), f)
    for name in ("places", "trails"):
        data = (work / f"{name}.tsv").read_bytes()
        where[name] = [tar.offset + 512, len(data)]
        tar.addfile(info(f"{name}.tsv", len(data)), io.BytesIO(data))
with dest.open("rb") as f:
    for name, (at, size) in where.items():
        f.seek(at)
        assert f.read(size) == (work / f"{name}.tsv").read_bytes(), name
    at, tid, size = struct.unpack("<QII", index[:16])
    f.seek(at)
    assert f.read(size) == tiles[0].read_bytes()
meta = {"version": datetime.date.today().strftime("%Y%m%d"), "bytes": dest.stat().st_size, **where}
(out / "romania-nav.json").write_text(json.dumps(meta))
print(meta, len(tiles), "plăci")
