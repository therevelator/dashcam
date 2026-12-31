#!/usr/bin/env bash
# Ce ar refuza Google Play, înainte să urci fișierul: check_aab.sh <aab> <apk din aceeași compilare>
# Manifestul se citește din APK (aapt2 nu știe AAB); vin din aceleași surse, cu aceleași setări.
set -euo pipefail
aab=$1 apk=$2 bad=0
tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
"${tools}aapt2" dump badging "$apk" > /tmp/badging.txt
grep -E "^package:|^(sdkVersion|minSdkVersion|targetSdkVersion)" /tmp/badging.txt
perms=$(grep -oE "^uses-permission[^:]*: name='[^']+'" /tmp/badging.txt | sed -E "s/.*'(.*)'/\1/" | sort -u)
echo "$perms"
fail() { echo "::error::$1"; bad=1; }
# cele pentru care Play cere explicații pe care nu le avem, sau pe care nu le folosim
for p in READ_MEDIA_IMAGES READ_MEDIA_VIDEO READ_MEDIA_AUDIO READ_MEDIA_VISUAL_USER_SELECTED WRITE_SETTINGS \
  REQUEST_IGNORE_BATTERY_OPTIMIZATIONS ACCESS_BACKGROUND_LOCATION QUERY_ALL_PACKAGES REQUEST_INSTALL_PACKAGES \
  MANAGE_EXTERNAL_STORAGE USE_FULL_SCREEN_INTENT SCHEDULE_EXACT_ALARM USE_EXACT_ALARM ACTIVITY_RECOGNITION READ_PHONE_STATE AD_ID; do
  if grep -qE "\.$p$" <<<"$perms"; then fail "permisiunea $p a revenit în manifest (vezi blockedPermissions din app.json)"; fi
done
grep -q "^package: name='ie.irongate.drive'" /tmp/badging.txt || fail "id-ul nu e ie.irongate.drive (lipsește EXPO_PUBLIC_PLAY=1?)"
target=$(sed -nE "s/^targetSdkVersion:'([0-9]+)'.*/\1/p" /tmp/badging.txt)
[ "${target:-0}" -ge 36 ] || fail "targetSdk $target, Play cere 36"
code=$(sed -nE "s/^package:.* versionCode='([0-9]+)'.*/\1/p" /tmp/badging.txt)
[ "$code" = "${EXPO_PUBLIC_BUILD:-$code}" ] || fail "versionCode $code nu e numărul build-ului ($EXPO_PUBLIC_BUILD)"
# Android 15+ poate folosi pagini de memorie de 16 KB: segmentele LOAD ale bibliotecilor pe 64 de biți se aliniază la 0x4000
libs=$(mktemp -d)
unzip -qo "$aab" 'base/lib/arm64-v8a/*.so' -d "$libs"
for so in "$libs"/base/lib/arm64-v8a/*.so; do
  while read -r align; do
    if (( align < 0x4000 )); then fail "$(basename "$so"): aliniere $align, Play cere 16 KB"; break; fi
  done < <(readelf -lW "$so" | awk '$1 == "LOAD" { print $NF }')
done
rm -rf "$libs"
ls -l "$aab"
[ $bad = 0 ] && echo "AAB: în regulă pentru Play"
exit $bad
