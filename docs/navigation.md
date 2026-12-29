# Offline navigation 🧪

Search, routes and turn-by-turn without internet, by car and on foot, in Day, Night and Offroad. Not tried on a phone.

Opened from *Navigation* on the Offroad screen, on the full-screen map, in *Quick access* and in *Menu → At the wheel*. It needs its own file (about 180 MB, on top of the Romania map), downloaded once from the same screen or from the Offroad map settings. Romania only.

## What it does

- **Search** places by name, with or without diacritics: *vf Leaota*, *lacul Bolboci*, *strada …*. Peaks, hills, passes, lakes, refuges, huts, springs, caves, castles, monasteries, viewpoints, campsites, settlements, streets, fuel, hospitals. Full addresses work (*bd. Unirii nr. 10, bl. A3, sector 3, București*): abbreviations are expanded, the street type and words such as *județul* only change the order, and the house number is looked up among the numbers OpenStreetMap has on that street. When it is missing, the nearest one within ten numbers is offered and named as such; with none near, the screen says so and leads to the middle of the street. A file from before house numbers still works, without them. A file that cannot be read is shown as an error, not as *nothing found*.
- **Marked trails** in their own tab, nearest first, with the blaze painted on the trees when OpenStreetMap has it. Picking one gives the way to its nearer end; standing on the trail (within 150 m), *Follow the marked trail* guides along it to its farther end.
- **Recommendation before the start:** on foot up to 1.5 km; by car if a road gets within 80 m; otherwise by car to where the road on the map ends, then on foot. Every option shows distance, time, how much is forest or field track, how much is path and its difficulty (SAC scale) when the map has it. What the map does not say is written as unknown. The chosen option is drawn on a map.
- **Guidance** uses the way-back machinery ([offroad.md](offroad.md#backtrack)): 3D arrows, the line on the map, the panel with what comes next. Each turn is spoken once early and once just before (`expo-speech`, the phone's own voices, silent when alerts are muted). Four fixes in a row off the route: a new route, at most every 15 s; on a marked trail it points back to the trail instead.
- **Places over the camera picture** 🧪, only in Offroad: peaks, lakes, hills, refuges and others, each in its direction, with name, altitude and distance. The app does not know what the terrain hides. The camera is not calibrated (66° along the long side is assumed), so labels can sit a little to the side. A switch in the navigation screen turns them off.

Settings: `nav.voice`, `nav.sights`. Peaks and landmarks show only in Offroad, on the full-screen camera and on the 3D map, never in Day and Night (owner's request, 2026-12-26). They turn on and off with the mountain button there or in the Offroad settings (the same setting); the mountain button next to the compass opens that camera with them on. The same setting and the same mountain button also work on the full-screen 3D map in Offroad (not in Day and Night): peaks and hills within 25 km are named on the map's horizon, in their direction (`horizonTags`); heights play no part there, because the map is flat. They need the navigation file, separate from the Romania map. When nothing shows, a message on the camera says why (`sightsWhy` in `src/lib/nav/core.ts`): no file (tap to download), camera off, front camera, no GPS, no heading, nothing within 25 km, phone tilted, or nothing in view, with the direction of the nearest one. The car and its colour are in `offroad.vehicle`, see [offroad.md](offroad.md#your-car-).

## Limits

- Barriers, washed-out roads and bans missing from OpenStreetMap are missing here too; the screen says so. No traffic, no closures.
- On long trips the road-surface breakdown is left out (over 190 km).
- The route to Leaota ends 450 m before the peak by car, then goes on foot, as on the map.

An engine failure is shown as *The route could not be calculated* with its reason; *no road or path* appears only when the engine really found none (`NO_ROUTE` in `core.ts`).

## Parts

| Path | What |
|---|---|
| `tools/nav/`, `.github/workflows/nav-data.yml` | builds `romania-nav.tar` from OpenStreetMap and publishes it monthly in release `nav-ro-v1`. **A push to `main` that touches `tools/nav/` or the workflow republishes it**; from a branch it only makes a draft release, for checking |
| `modules/offline-nav/` | native engine: Valhalla through [valhalla-mobile](https://github.com/Rallista/valhalla-mobile) 0.6.6 (MIT), JSON in, JSON out. On iPhone the library is downloaded at `pod install`, with a fixed checksum, together with the time zone database it needs (`NavFiles.swift` puts it in `Library/tzdata`; without it every route fails) |
| `tools/nav-ios/`, `.github/workflows/nav-ios.yml` | runs the iPhone engine with the published file in an iPhone simulator |
| `src/lib/nav/core.ts` | calculations without imports: answers, recommendation, prompts, search, projection over the camera. Checked by `tools/nav-app/check_nav.mts` on real answers |
| `src/lib/nav/engine.ts`, `nav.ts`, `places.ts` | opening the file and asking for routes; the running navigation and voice; search texts |
| `src/components/nav/` | search and route choice (`NavSheet`), places over the camera (`Sights`) |

The graph is built with pyvalhalla 3.9.3 and read by Valhalla 3.9.2. Keep both on the same minor version.

## The file

A tar: `places.tsv`, `trails.tsv` and `houses.tsv` (one line per street, read only when a number is asked; its place is in the last column of the street's row) first, as plain text, then the routing tiles as `.gph.gz`. `romania-nav.json` gives the version, the size and `[offset, length]` of the texts. At first use the app moves the tiles to a folder next to it, last one first, cutting the tar after each, so it needs no double space and can continue if interrupted. Valhalla reads the compressed tiles straight from that folder.

## Left to do

- A phone: nothing here was tried on one. Emulator suite `nav` (Android 14) passes the whole path: download, search, options, start, next turn, new route, marked trails, places over the camera. On iPhone no route worked up to build 149 (the time zone database was missing); the engine is now checked in the simulator, the whole app not yet on a phone.
- Android 7.0 downloads the file only thanks to the root certificates the app brings (see [build.md](build.md#android-7-check)). Do not add a second network security config here.
