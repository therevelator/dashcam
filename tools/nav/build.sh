#!/usr/bin/env bash
# Rutele, locurile și traseele marcate ale României, într-un singur fișier. build.sh <ro.osm.pbf> <folder de ieșire>
# Cere: pip install pyvalhalla osmium shapely. Formatul: docs/navigation.md
set -euo pipefail
PBF=$(realpath "$1")
OUT=$(realpath "$2")
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
python "$here/places.py" "$PBF" "$work/places.tsv" "$work/trails.tsv" "$work/houses.tsv" | tee "$OUT/stats.txt"
python "$here/graph.py" "$PBF" "$work"
python "$here/pack.py" "$work" "$OUT" | tee -a "$OUT/stats.txt"
