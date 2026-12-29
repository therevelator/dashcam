# Map 🧪

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

The map of the app: full screen in the dashcam theme, small over the camera picture, and in place of the picture while the camera is off. Drawn by MapLibre Native from one file on the phone, without server or signal. The full-screen map in the theme is new and was seen only in browser pictures, not on a phone.

## Where the map comes from

1. **Romania file** (`romania.pmtiles`), once downloaded. Tracks with their grade, paths, springs, shelters, fords, gates, peaks and contour lines every 20 m.
2. **OpenFreeMap** over the internet, when there is no file for that place. No track grades, no contour lines.
3. **Areas** of other countries saved from OpenFreeMap (`OfflineManager`), when there is no internet.

`src/lib/map/source.ts` chooses, by the position of the car, or by the middle of the map when it was moved by hand. Without any of the three, the full screen says that there is no map here and offers the download.

## Code

- `src/lib/map/style.ts`: the style, in three colour sets (day, night, black) and for the two kinds of data. No runtime imports, checked in Node.
- `src/lib/map/offline.ts`: Romania file: progress, pause, resume, update, delete. The old map stays until the new one is complete. The version is in the file name, because MapLibre remembers a file's directory by its address.
- `src/lib/map/zones.ts`: areas. OpenFreeMap allows at most 3,000 tiles and 50 MB per download, started by the user, so the limit is about 70 by 70 km.
- `src/lib/map/assets.ts`: copies the fonts and icons from the app to files (on Android an image from the APK must go through `new Asset` without its size, otherwise expo-asset returns only a resource name and no map loads, online or offline); MapLibre reads letters only from an address. Letters outside Latin and Cyrillic are not drawn.
- `src/components/map/LiveMap.tsx`: the map itself, used by the full screen (`MapScreen.tsx`), the small map and the camera-off screen. `MapDownloads.tsx` is the download list, also in *Settings → System → Downloads*. The download needs the size of the map plus 500 MB free.

## Full screen

Opened by tapping the small map, from *Quick access → 3D map*, or from the map shown with the camera off. Code: `MapScreen.tsx`, `MapDock.tsx`, `HeadingTape.tsx`.

- **It keeps the dashcam theme.** Panels, buttons and the compass take their colours, frames and corners from the theme in use (`useMapLook` in `look.tsx`, which reads the same skins as the pills over the camera). See-through themes get a more solid background here, because the map is lighter than the camera picture.
- **Bottom edge:** the *Navigation* button, which opens the search. With a route running, the same place shows the next turn, the distance left, what comes next and *Stop*; orange = off the route. Under it, a **compass** drawn as a sliding tape, with the heading in the middle and a wedge towards the route. In landscape the two sit side by side.
- **Top:** back, speed and altitude, offline maps (downloads and map colours).
- **Sides:** back to the camera, legend, 2D / 3D, zoom, north or direction of travel up. After the map is moved by hand, the last one becomes *back to the car*. In landscape the buttons stand in a row, to leave room for the map.
- The car is always drawn above the bottom strip. Recording and the trip are not touched by opening or closing the map.

## 3D

The *3D / 2D* button on the full map (`settings.map.view3d`, on by default); the map shown with the camera off has the same button and follows the same setting.

- **Two fingers dragged up or down** change the angle, from 10° (seen almost from above, no sky) to 80°. The angle is kept in `map.tilt`; `null` = our own, below. On Android the library cuts this gesture at 60°, so `SteepCamera.byHand` in the patch continues it.
- `settings.map` also keeps the zoom (separately for 2D and 3D) and north up. Only what is chosen while the map follows the car is kept, not a zoom on some other place.

- By default, 3D = seen from behind the car, close to the ground (zoom 17), tilted 66–77° so that the **horizon** sits at about a quarter of the screen, with a sky and haze above it. The angle depends on where the car stands on the screen (`pitchFor` in `src/lib/map/glide.ts`).
- MapLibre accepts more than 60° only through our patch (`patches/@maplibre+…`): `SteepCamera.java` on Android, `maximumPitch` on iOS. It draws no sky, so `LiveMap.tsx` does, at the height given by the real tilt read back from the map. If the patch stops working after an upgrade, the map stays at 60° and the sky is not drawn.
- Above 60° only the tiles near the car are loaded in full detail (tile LOD radius 1, scale 1.5, in the same patch), otherwise the view to the horizon is too heavy.
- Hill shading, and buildings raised from zoom 15, at most 8 m so that they do not hide the road. MapLibre Native has **no terrain mesh**, so mountains are shaded and have contour lines, but do not rise from the ground.
- Heights: `romania-relief.pmtiles` from the phone, otherwise public Mapzen tiles over the internet (AWS Open Data). With neither, only the shading is missing. The small map is flat and unshaded, to stay light.
- `romania-relief.pmtiles` is a second download (*3D terrain, Romania*), handled by the same code as the map. Made by `tools/offroad-relief/relief.py` + `.github/workflows/offroad-relief.yml` from Copernicus GLO-30: terrarium PNG, 512 px, zoom 6–10, steps of 0.5 m (150 MB). Terrain does not change, so it is not rebuilt monthly.
- The route is a wide see-through blue line, without arrows on it.
- On an old phone the tilted map can be slow; use 2D there.

## Small map over the camera

In Day and Night, the map button in the top bar (every theme) shows a small map over the camera picture, at the lower left, above the theme's panels: 250 m around the car, flat, direction of travel up, with the track of the trip and the route. Tap it for the full map. **Touch and hold it, then drag it anywhere** (`MiniFloat.tsx`, `lib/miniPlace.ts`): the place is kept for portrait and landscape separately (`settings.miniMapPos`); *Settings → Screen and theme → Small map position → Reset* puts it back. Once moved, the theme no longer keeps room for it, and it hides while an alert shows underneath. Off by default, then remembered (`settings.miniMap`). It is missing in Parking and while the camera is off, when the map already fills the screen. Code: `MiniMap.tsx`, `RoadMini` in `RoadWay.tsx`; each theme places it with `miniMapSize()` (`hud/types.ts`).

## The track on the road 🧪

A phone's GPS is a few metres off, and the map draws the middle of the road, not your lane, so the measured line runs beside the road. On the map, the track of the trip, the route and the car are therefore **drawn on the road** (`src/lib/map/roadSnap.ts`, `src/hooks/useRoadSnap.ts`).

- Only within 12 m of a road that goes the way the car goes (5 m for a footpath). Anywhere else, in a field or across a road, the line stays where the GPS measured it.
- Between two points the line follows the corners of the road. The road the car was on is preferred over one next to it; two roads a few metres apart can still be confused.
- **Drawing only.** The saved track, distances, GPX, trip reports and signed evidence keep the measured positions, and so does the map in *Trip details* (`RouteMap.tsx`).
- Roads come from the downloaded Romania file or, without it, from the online map (zoom 14 tiles, up to 48 kept in memory). Downloaded zones abroad can't be read by the app, so there the line stays as measured.

## Movement

GPS gives one position per second. `src/lib/map/glide.ts` continues with the speed between the last two positions, so the camera moves without stops between them; the car is drawn at most 2.5 s ahead of the last position, then the map waits for the signal. The track still ends at the last real position. Checked by simulation in `tools/map/check_map.mts`.

## Colours

| Line | Meaning |
|---|---|
| Orange-brown, continuous | track grade 1–2 |
| Red, dashed | track grade 3–5 |
| Brown, long dashes | track without a grade in OpenStreetMap |
| White road with a brown dashed middle | ordinary road, unpaved |
| Purple, dotted | path |
| Fainter track | closed or private in OpenStreetMap |

*Offline maps → Map colours*, from the layers button of the full-screen map (`map.theme`): automatic follows the sun; at night the themes with a black background get the black map.

## The Romania file

The folder, workflow and release keep `offroad-map` in their names on purpose: phones already have the file and look for updates there, and IronGate Overland downloads the same one.

`tools/offroad-map` + `.github/workflows/offroad-map.yml`: OpenStreetMap extract, contour lines from Copernicus GLO-30, Planetiler with `schema.yml`. Published monthly in the release `offroad-map-ro-v1` (495 MB on 2026-12-22), with `romania.json` (version and size). `check_map.py` must pass before publishing. If a source is down, last month's file stays.

- GLO-30 measures the surface, so forest canopy shifts contour lines by some metres. It is smoothed to about 60 m.
- Track grades depend on OpenStreetMap volunteers and are often missing.
- Credits are shown on the full-screen map: © OpenStreetMap, Copernicus DEM © DLR, Airbus; online also OpenFreeMap © OpenMapTiles.

## Native build

`@maplibre/maplibre-react-native` is a native library with a config plugin in `app.json`, so a JavaScript-only update is not enough: the app must be rebuilt. CI does it on every push to `main`. Locally: `npx expo prebuild`, then `npx expo run:android` or `npx expo run:ios`. It does not run in Expo Go.

On the Android emulator, street names and icons are drawn only with `-gpu swangle_indirect` (suites `map` and `camoff`); with `swiftshader_indirect` names are missing and icons are white squares. The emulator does that, not the style.

Checks: `node --experimental-strip-types tools/map/check_map.mts`. A branch that changes `package.json` or `app.json` is compiled by `.github/workflows/native-check.yml`, without a release.
