#!/bin/sh
# Pe Android 7, „adb shell” rămâne uneori agățat cât pornește emulatorul și ține tot testul pe loc.
# Închidem întrebările care stau de peste 20 s; cine le-a pus întreabă din nou.
while sleep 5; do
  ps -eo pid=,etimes=,args= | awk '$2 > 20 && /adb -s emulator-[0-9]+ shell/ && !/awk/ { print $1 }' | xargs -r kill 2>/dev/null
done
