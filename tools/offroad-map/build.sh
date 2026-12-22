#!/usr/bin/env bash
# Construiește romania.pmtiles. build.sh <planetiler.jar> <ieșire.pmtiles>
# Are nevoie în data/ de: ro.osm.pbf, contours.gpkg (contours.sh), water-polygons-split-3857.zip, romania.poly
set -euo pipefail
JAR=$1
OUT=$2
here=$(cd "$(dirname "$0")" && pwd)
JAVA=${JAVA:-java}
"$JAVA" -jar "$JAR" verify "$here/schema.yml"
args=()
# curbele și marea se taie la graniță
[ -s data/romania.poly ] && args+=(--polygon=data/romania.poly)
"$JAVA" -Xmx"${HEAP:-8g}" -jar "$JAR" generate-custom --schema="$here/schema.yml" --output="$OUT" --force --maxzoom=14 "${args[@]}"
