#!/usr/bin/env bash
# Se pot deschide serverele aplicației de pe Android 7.0? Verifică lanțul fiecăruia față de rădăcinile din
# Android 7.0 (AOSP), singure și împreună cu cele din aplicație (dashcam_roots.pem).
# Rulează pe GitHub (tls-check.yml): un proxy care desface HTTPS ar arăta alt lanț.
set -uo pipefail
cd "$(dirname "$0")/../.."
EXTRA=modules/dashcam-storage/android/src/main/res/raw/dashcam_roots.pem
HOSTS="github.com release-assets.githubusercontent.com objects.githubusercontent.com raw.githubusercontent.com irongate.ie s3.amazonaws.com
tiles.openfreemap.org tile.openstreetmap.org unpkg.com cdn.jsdelivr.net api.telegram.org www.googleapis.com oauth2.googleapis.com accounts.google.com
www.google.com maps.google.com drive.google.com serveo.net free.pinggy.io localhost.run"
T=$(mktemp -d)
mkdir "$T/a7"
curl -fsSL https://android.googlesource.com/platform/system/ca-certificates/+archive/refs/tags/android-7.0.0_r1/files.tar.gz | tar xz -C "$T/a7" || exit 2
for f in "$T"/a7/*; do openssl x509 -in "$f" 2>/dev/null; done > "$T/a7.pem"
cat "$T/a7.pem" "$EXTRA" > "$T/both.pem"
echo "Android 7.0: $(grep -c BEGIN "$T/a7.pem") rădăcini; în plus în aplicație: $(grep -c BEGIN "$EXTRA")"
bad=0
for h in $HOSTS; do
  echo | timeout 20 openssl s_client -connect "$h:443" -servername "$h" -showcerts 2>/dev/null | awk '/BEGIN CERT/,/END CERT/' > "$T/chain.pem"
  if ! [ -s "$T/chain.pem" ]; then echo "?    $h: nu răspunde pe 443"; continue; fi
  openssl x509 -in "$T/chain.pem" > "$T/leaf.pem"
  try() { openssl verify -no-CApath -no-CAstore -CAfile "$1" -untrusted "$T/chain.pem" -verify_hostname "$h" "$T/leaf.pem" >/dev/null 2>&1 && echo da || echo NU; }
  a=$(try "$T/a7.pem"); b=$(try "$T/both.pem")
  last=$(openssl crl2pkcs7 -nocrl -certfile "$T/chain.pem" | openssl pkcs7 -print_certs -noout | grep issuer | tail -1)
  echo "$([ "$b" = da ] && echo 'ok  ' || echo 'RĂU ') $h  Android 7.0: $a  cu aplicația: $b  ${last}"
  [ "$b" = da ] || bad=1
done
exit $bad
