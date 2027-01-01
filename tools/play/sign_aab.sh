#!/usr/bin/env bash
# Semnează AAB-ul pentru Google Play: sign_aab.sh <app-release.aab> <nume fără extensie>
# Cheia vine din KEYSTORE (base64), STORE_PASS și KEY_ALIAS. Fără ea iese <nume>-NESEMNAT.aab, pe care Play îl refuză.
set -euo pipefail
in=$1 out=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$in" "$work/app.aab"
# Gradle semnează cu cheia debug, iar Play nu primește nici cheia aceea, nici două semnături
zip -qd "$work/app.aab" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/*.EC' 'META-INF/*.DSA' 'META-INF/MANIFEST.MF' || true
if unzip -l "$work/app.aab" | grep -qE 'META-INF/[^/]+\.(SF|RSA|EC|DSA)$'; then echo "::error::semnătura debug a rămas în AAB"; exit 1; fi
if [ -z "${KEYSTORE:-}" ]; then
  echo "::notice::AAB nesemnat: lipsesc secretele PLAY_UPLOAD_* (docs/play-store.md)"
  cp "$work/app.aab" "$out-NESEMNAT.aab"
  exit 0
fi
echo "$KEYSTORE" | base64 -d > "$work/upload.jks"
jarsigner -keystore "$work/upload.jks" -storepass:env STORE_PASS -sigalg SHA256withRSA -digestalg SHA-256 "$work/app.aab" "$KEY_ALIAS" > /dev/null
jarsigner -verify "$work/app.aab" | grep -q 'jar verified'
cp "$work/app.aab" "$out.aab"
echo "AAB semnat: $out.aab"
