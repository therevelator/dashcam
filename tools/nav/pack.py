"""Pune textele și graful într-un singur .tar. pack.py <folder> <ieșire>

Textele stau la început, neîmpachetate: aplicația le citește direct, după pozițiile din romania-nav.json. După ele vin
plăcile grafului, fiecare .gph.gz (Valhalla le citește așa, dintr-un folder): fișierul scade la mai puțin de jumătate.
Aplicația le scoate la prima folosire, de la ultima la prima, și taie fișierul pe măsură ce le scoate.
"""
import datetime
import gzip
import io
import json
import pathlib
import sys
import tarfile

work, out = map(pathlib.Path, sys.argv[1:3])
tiles = sorted((work / "tiles").rglob("*.gph"))
assert len(tiles) > 50, "graful e gol"

dest = out / "romania-nav.tar"
where = {}
with tarfile.open(dest, "w", format=tarfile.USTAR_FORMAT) as tar:
    def add(name, data):
        info = tarfile.TarInfo(name)
        info.size = len(data)
        at = tar.offset + 512
        tar.addfile(info, io.BytesIO(data))
        return [at, len(data)]

    for name in ("places", "trails", "houses"):
        where[name] = add(f"{name}.tsv", (work / f"{name}.tsv").read_bytes())
    for p in tiles:
        add(f"{p.relative_to(work / 'tiles')}.gz", gzip.compress(p.read_bytes(), 9, mtime=0))
with dest.open("rb") as f:
    for name, (at, size) in where.items():
        f.seek(at)
        assert f.read(size) == (work / f"{name}.tsv").read_bytes(), name
meta = {"version": datetime.date.today().isoformat(), "bytes": dest.stat().st_size, **where}
(out / "romania-nav.json").write_text(json.dumps(meta))
print(meta, len(tiles), "plăci")
