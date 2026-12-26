#!/bin/sh
# Motorul de rute pentru iPhone, din release-ul oficial valhalla-mobile (licență MIT). Aceeași versiune ca în android/build.gradle.
set -eu
cd "$(dirname "$0")"
VERSION=0.6.6
SHA=b28e73f6d314fa7fea9f27f1ce8683867f3afec920411d35dddeb8419bbc5518
ZONES_SHA=0d28b24fbbe940be9e0522086358ba74a438e4d81d2da4a2d290db929b7a8649
DONE="$VERSION+tzdata"
[ "$(cat vendor/version 2>/dev/null || true)" = "$DONE" ] && exit 0
rm -rf vendor
mkdir vendor
curl -fsSL --retry 5 --retry-all-errors -o vendor/v.zip "https://github.com/Rallista/valhalla-mobile/releases/download/$VERSION/valhalla-wrapper.xcframework.zip"
echo "$SHA  vendor/v.zip" | shasum -a 256 -c -
unzip -q vendor/v.zip -d vendor
rm vendor/v.zip
# antetele lui (boost, absl, protobuf) s-ar amesteca cu cele din React Native; NavEngine.mm nu are nevoie de ele
for h in vendor/valhalla-wrapper.xcframework/*/Headers; do rm -rf "$h"; mkdir "$h"; touch "$h/.keep"; done
# baza de fusuri orare a aceleiași versiuni; din arhivă trebuie doar ce citește biblioteca
curl -fsSL --retry 5 --retry-all-errors -o vendor/tz.tar "https://raw.githubusercontent.com/Rallista/valhalla-mobile/$VERSION/apple/Sources/Valhalla/SupportData/tzdata.tar"
echo "$ZONES_SHA  vendor/tz.tar" | shasum -a 256 -c -
mkdir vendor/tzdata
for f in version africa antarctica asia australasia backward etcetera europe northamerica southamerica leapseconds; do
  tar -xOf vendor/tz.tar "./$f" > "vendor/tzdata/$f" 2>/dev/null
  [ -s "vendor/tzdata/$f" ]
done
rm vendor/tz.tar
echo "$DONE" > vendor/version
