#!/bin/sh
# Motorul de rute pe un simulator de iPhone, pe fișierul publicat. Cere un Mac cu Xcode: sh tools/nav-ios/run.sh
set -eu
cd "$(dirname "$0")/../.."
SRC=modules/offline-nav/ios
OUT=$(mktemp -d)
sh $SRC/fetch_valhalla.sh &
curl -fsSL --retry 5 --retry-all-errors -o "$OUT/romania-nav.tar" https://github.com/therevelator/dashcam/releases/download/nav-ro-v1/romania-nav.tar
wait $!
# aplicația taie fișierul când îl despachetează; a doua probă pornește tot de la cel întreg
mkdir "$OUT/a" "$OUT/b"
cp "$OUT/romania-nav.tar" "$OUT/a/nav.tar"
mv "$OUT/romania-nav.tar" "$OUT/b/nav.tar"

TARGET=arm64-apple-ios16.4-simulator
SDK=$(xcrun --sdk iphonesimulator --show-sdk-path)
xcrun clang++ -std=c++20 -fobjc-arc -target $TARGET -isysroot "$SDK" -c $SRC/NavEngine.mm -o "$OUT/NavEngine.o"
xcrun swiftc -target $TARGET -sdk "$SDK" -import-objc-header $SRC/NavEngine.h $SRC/NavFiles.swift tools/nav-ios/main.swift \
  "$OUT/NavEngine.o" $SRC/vendor/valhalla-wrapper.xcframework/ios-arm64_x86_64-simulator/libvalhalla_all.a -lz -lc++ -o "$OUT/nav"

PHONE=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; print(next(d["udid"] for r, l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")))')
xcrun simctl bootstatus "$PHONE" -b
for probe in a b; do
  # un telefon gol: și biblioteca, și aplicația caută Library aici
  export SIMCTL_CHILD_CFFIXED_USER_HOME="$OUT/$probe"
  mkdir "$OUT/$probe/Library"
  [ $probe = a ] && zones= || zones="$PWD/$SRC/vendor/tzdata"
  xcrun simctl spawn "$PHONE" "$OUT/nav" "$OUT/$probe/nav.tar" "$PWD/src/lib/nav/valhalla.json" ${zones:+"$zones"}
done
