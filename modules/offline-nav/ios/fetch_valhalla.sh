#!/bin/sh
# Motorul de rute pentru iPhone, din release-ul oficial valhalla-mobile (licență MIT). Aceeași versiune ca în android/build.gradle.
set -eu
cd "$(dirname "$0")"
VERSION=0.6.6
SHA=b28e73f6d314fa7fea9f27f1ce8683867f3afec920411d35dddeb8419bbc5518
[ "$(cat vendor/version 2>/dev/null || true)" = "$VERSION" ] && exit 0
rm -rf vendor
mkdir vendor
curl -fsSL --retry 5 --retry-all-errors -o vendor/v.zip "https://github.com/Rallista/valhalla-mobile/releases/download/$VERSION/valhalla-wrapper.xcframework.zip"
echo "$SHA  vendor/v.zip" | shasum -a 256 -c -
unzip -q vendor/v.zip -d vendor
rm vendor/v.zip
# antetele lui (boost, absl, protobuf) s-ar amesteca cu cele din React Native; NavEngine.mm nu are nevoie de ele
for h in vendor/valhalla-wrapper.xcframework/*/Headers; do rm -rf "$h"; mkdir "$h"; touch "$h/.keep"; done
echo "$VERSION" > vendor/version
