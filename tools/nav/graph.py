"""Graful de drumuri și poteci pentru motorul de rute (Valhalla). graph.py <ro.osm.pbf> <folder>"""
import json
import subprocess
import sys

from valhalla import get_config

pbf, work = sys.argv[1:3]
c = get_config(tile_extract=f"{work}/tiles.tar", tile_dir=f"{work}/tiles", verbose=True)
c["mjolnir"].update({"admin": f"{work}/admin.sqlite", "timezone": "", "include_bicycle": False, "include_driveways": False, "include_construction": False, "include_platforms": False})
json.dump(c, open(f"{work}/valhalla.json", "w"), indent=1)
for tool in (["valhalla_build_admins", "-c", f"{work}/valhalla.json", pbf], ["valhalla_build_tiles", "-c", f"{work}/valhalla.json", pbf]):
    subprocess.run([sys.executable, "-m", "valhalla", *tool], check=True)
