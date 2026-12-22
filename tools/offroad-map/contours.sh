#!/usr/bin/env bash
# Curbele de nivel ale României din Copernicus DEM GLO-30 (public, pe AWS), într-un GeoPackage.
# contours.sh <ieșire.gpkg> [plăci, ex. N45_00_E025]      cere gdal-bin și curl
set -euo pipefail
OUT=$1
shift
WORK=${WORK:-data/dem}
STEP=20
mkdir -p "$WORK"

# colțul de sud-vest al fiecărui grad pe care îl atinge România
tiles=("$@")
if [ ${#tiles[@]} -eq 0 ]; then
  while read -r lat a b; do
    for lon in $(seq "$a" "$b"); do tiles+=("N${lat}_00_E0${lon}"); done
  done <<'ROWS'
43 22 28
44 21 29
45 20 29
46 20 28
47 21 28
48 22 27
ROWS
fi

fetch() {
  local n="Copernicus_DSM_COG_10_$1_00_DEM"
  [ -s "$WORK/$1.tif" ] && return
  # lipsește doar unde e numai mare
  curl -fsS --retry 5 --retry-all-errors -o "$WORK/$1.part" "https://copernicus-dem-30m.s3.amazonaws.com/$n/$n.tif" && mv "$WORK/$1.part" "$WORK/$1.tif" || echo "fără placă: $1"
}
export -f fetch
export WORK
printf '%s\n' "${tiles[@]}" | xargs -P 8 -I{} bash -c 'fetch {}'
gdalbuildvrt -q -overwrite "$WORK/all.vrt" "$WORK"/N*.tif

one() {
  local t=$1 lat lon
  [ -s "$WORK/$t.tif" ] || return 0
  lat=$((10#${t:1:2})) lon=$((10#${t:8:3}))
  # modelul vede și copacii: netezit la ~60 m, curbele urmează terenul și ocupă mult mai puțin.
  # O margine în plus în est și sud, ca bucățile vecine să se atingă.
  gdalwarp -q -overwrite -r cubicspline -tr 0.000555555556 0.000555555556 -te "$lon" "$(awk "BEGIN{print $lat-0.000555555556}")" "$(awk "BEGIN{print $lon+1.000555555556}")" $((lat + 1)) "$WORK/all.vrt" "$WORK/$t.s.tif"
  gdal_contour -q -i "$2" -a ele -f FlatGeobuf "$WORK/$t.s.tif" "$WORK/$t.fgb" -nln contour
  rm -f "$WORK/$t.s.tif"
}
export -f one
rm -f "$WORK"/*.fgb "$OUT"
printf '%s\n' "${tiles[@]}" | xargs -P "$(nproc)" -I{} bash -c "one {} $STEP"
for f in "$WORK"/*.fgb; do
  ogr2ogr -f GPKG -append -nln contour -nlt LINESTRING -where 'ele > 0' -gt 200000 "$OUT" "$f"
done
ogrinfo -so "$OUT" contour | grep -E 'Feature Count|Extent'
